import {
  Entry,
  ErrorCode,
  GitAdapter,
  GitAdapterError,
} from '@commitspark/git-adapter'
import { mock } from 'jest-mock-extended'
import { createClient } from '../../../src'
import { mockEntries } from '../../git-adapter-mock'

const fromRef = 'release-1'
const fromHash = 'aaaa'
const toRef = 'main'
const toHash = 'bbbb'

function createGitAdapter(fromEntries: Entry[], toEntries: Entry[]) {
  const gitAdapter = mock<GitAdapter>()
  gitAdapter.getLatestCommitHash.calledWith(fromRef).mockResolvedValue(fromHash)
  gitAdapter.getLatestCommitHash.calledWith(toRef).mockResolvedValue(toHash)
  mockEntries(gitAdapter, fromHash, fromEntries)
  mockEntries(gitAdapter, toHash, toEntries)
  return gitAdapter
}

const product = (id: string, name: string): Entry => ({
  id,
  metadata: { type: 'Product' },
  data: { name },
})

describe('Entry changes', () => {
  it('should list added, modified and deleted entries ordered by entry ID', async () => {
    const gitAdapter = createGitAdapter(
      [
        product('books', 'Books'),
        product('pen', 'Pen'),
        product('shirt', 'Shirt'),
      ],
      [
        product('books', 'Books'),
        product('cup', 'Cup'),
        product('shirt', 'T-Shirt'),
      ],
    )
    const client = await createClient(gitAdapter)

    const result = await client.getEntryChanges(fromRef, toRef)

    expect(result).toStrictEqual({
      from: fromHash,
      to: toHash,
      changes: [
        { id: 'cup', kind: 'ADDED', type: 'Product', previousType: null },
        { id: 'pen', kind: 'DELETED', type: null, previousType: 'Product' },
        {
          id: 'shirt',
          kind: 'MODIFIED',
          type: 'Product',
          previousType: 'Product',
        },
      ],
    })
  })

  it('should order changes by Unicode code point of the entry ID', async () => {
    // U+1F600 is above U+FFFF and is ordered before U+FFFD by UTF-16 code units, but after it by code points
    const gitAdapter = createGitAdapter(
      [],
      [product('\u{1F600}', 'Smiley'), product('�', 'Replacement')],
    )
    const client = await createClient(gitAdapter)

    const result = await client.getEntryChanges(fromRef, toRef)

    expect(result.changes.map((change) => change.id)).toStrictEqual([
      '�',
      '\u{1F600}',
    ])
  })

  it('should report the previous type of an entry whose type changed', async () => {
    const gitAdapter = createGitAdapter(
      [{ id: 'home', metadata: { type: 'Page' }, data: { title: 'Home' } }],
      [
        {
          id: 'home',
          metadata: { type: 'LandingPage' },
          data: { title: 'Home' },
        },
      ],
    )
    const client = await createClient(gitAdapter)

    const result = await client.getEntryChanges(fromRef, toRef)

    expect(result.changes).toStrictEqual([
      {
        id: 'home',
        kind: 'MODIFIED',
        type: 'LandingPage',
        previousType: 'Page',
      },
    ])
  })

  it('should report a renamed entry as deleted and added', async () => {
    const gitAdapter = createGitAdapter(
      [product('pen', 'Pen')],
      [product('ballpoint-pen', 'Pen')],
    )
    const client = await createClient(gitAdapter)

    const result = await client.getEntryChanges(fromRef, toRef)

    expect(result.changes).toStrictEqual([
      {
        id: 'ballpoint-pen',
        kind: 'ADDED',
        type: 'Product',
        previousType: null,
      },
      { id: 'pen', kind: 'DELETED', type: null, previousType: 'Product' },
    ])
  })

  it('should report an entry as modified if only its file hash changed', async () => {
    const pen = product('pen', 'Pen')
    const gitAdapter = mock<GitAdapter>()
    gitAdapter.getLatestCommitHash
      .calledWith(fromRef)
      .mockResolvedValue(fromHash)
    gitAdapter.getLatestCommitHash.calledWith(toRef).mockResolvedValue(toHash)
    // equal data stored in differently formatted files has different hashes
    gitAdapter.getEntryHashes.mockImplementation(async (commitHash) => [
      { id: 'pen', hash: `pen-${commitHash}` },
    ])
    gitAdapter.getEntriesByIds.mockResolvedValue([pen])
    const client = await createClient(gitAdapter)

    const result = await client.getEntryChanges(fromRef, toRef)

    expect(result.changes).toStrictEqual([
      {
        id: 'pen',
        kind: 'MODIFIED',
        type: 'Product',
        previousType: 'Product',
      },
    ])
  })

  it('should list no changes when comparing a commit with itself', async () => {
    const gitAdapter = createGitAdapter([], [product('pen', 'Pen')])
    const client = await createClient(gitAdapter)

    const result = await client.getEntryChanges(toRef, toRef)

    expect(result).toStrictEqual({ from: toHash, to: toHash, changes: [] })
  })

  it('should list no changes for different refs of the same commit', async () => {
    const gitAdapter = createGitAdapter([], [product('pen', 'Pen')])
    gitAdapter.getLatestCommitHash.calledWith('v1.0').mockResolvedValue(toHash)
    const client = await createClient(gitAdapter)

    const result = await client.getEntryChanges('v1.0', toRef)

    expect(result).toStrictEqual({ from: toHash, to: toHash, changes: [] })
  })

  it('should fetch content shared by both commits only once', async () => {
    const shared = Array.from({ length: 10 }, (_, index) =>
      product(`product-${index}`, `Product ${index}`),
    )
    const gitAdapter = createGitAdapter(
      [...shared, product('pen', 'Pen')],
      [...shared, product('pen', 'Ballpoint pen')],
    )
    const client = await createClient(gitAdapter)

    await client.getEntryChanges(fromRef, toRef)

    const fetchedIds = gitAdapter.getEntriesByIds.mock.calls.flatMap(
      ([, ids]) => ids,
    )
    expect(fetchedIds).toHaveLength(shared.length + 2)
  })

  it.each([
    ['from', 'unknown', toRef],
    ['to', fromRef, 'unknown'],
  ])(
    'should fail with NOT_FOUND for an unknown %s ref',
    async (_, from, to) => {
      const gitAdapter = createGitAdapter([], [])
      gitAdapter.getLatestCommitHash
        .calledWith('unknown')
        .mockRejectedValue(
          new GitAdapterError(ErrorCode.NOT_FOUND, 'Ref "unknown" not found'),
        )
      const client = await createClient(gitAdapter)

      await expect(client.getEntryChanges(from, to)).rejects.toMatchObject({
        extensions: { code: 'NOT_FOUND' },
      })
    },
  )

  it('should pass on errors of the Git adapter when reading entries', async () => {
    const gitAdapter = createGitAdapter([], [])
    gitAdapter.getEntryHashes
      .calledWith(fromHash)
      .mockRejectedValue(
        new GitAdapterError(ErrorCode.INTERNAL_ERROR, 'Storage unavailable'),
      )
    const client = await createClient(gitAdapter)

    await expect(client.getEntryChanges(fromRef, toRef)).rejects.toMatchObject({
      extensions: { code: 'INTERNAL_ERROR' },
    })
  })

  it('should fail with BAD_REPOSITORY_DATA if an entry has no type', async () => {
    const gitAdapter = createGitAdapter(
      [{ id: 'broken', metadata: {}, data: {} } as unknown as Entry],
      [],
    )
    const client = await createClient(gitAdapter)

    await expect(client.getEntryChanges(fromRef, toRef)).rejects.toMatchObject({
      extensions: { code: 'BAD_REPOSITORY_DATA' },
    })
  })
})
