import {
  CommitDraft,
  Entry,
  ErrorCode,
  GitAdapter,
  GitAdapterError,
} from '@commitspark/git-adapter'
import { mock, MockProxy } from 'jest-mock-extended'
import { createClient, RequestOptions } from '../../../src'
import { mockEntries } from '../../git-adapter-mock'

// the rules for valid authors are covered by the unit tests of validateCommitAuthor() in @commitspark/git-adapter
describe('Commit author', () => {
  const branch = 'main'
  const headHash = 'head'
  const author = { name: 'Jane Doe', email: 'jane@example.com' }

  const schema = `directive @Entry on OBJECT

type Note @Entry {
    id: ID!
    text: String
}`

  const note: Entry = {
    id: 'note',
    metadata: { type: 'Note' },
    data: { text: 'Text', unknown: 'value' },
  }

  let gitAdapter: MockProxy<GitAdapter>
  let commitDrafts: CommitDraft[]

  const createNote = `mutation {
    createNote(id: "new", data: { text: "New" }) { id }
  }`

  beforeEach(() => {
    gitAdapter = mock<GitAdapter>()
    gitAdapter.getLatestCommitHash
      .calledWith(branch)
      .mockResolvedValue(headHash)
    gitAdapter.getSchema.mockResolvedValue(schema)
    mockEntries(gitAdapter, headHash, [note])
    // the created entry is read from the new commit
    mockEntries(gitAdapter, 'new', [
      note,
      { id: 'new', metadata: { type: 'Note' }, data: { text: 'New' } },
    ])
    commitDrafts = []
    gitAdapter.createCommit.mockImplementation(async (commitDraft) => {
      commitDrafts.push(commitDraft)
      return { commitHash: 'new' }
    })
  })

  it('should pass the author of a GraphQL request to the Git adapter', async () => {
    const client = await createClient(gitAdapter)

    const result = await client.postGraphQL(
      branch,
      { query: createNote },
      { author },
    )

    expect(result.errors).toBeUndefined()
    expect(commitDrafts).toHaveLength(1)
    expect(commitDrafts[0].author).toEqual(author)
  })

  it('should pass no author to the Git adapter if none is given', async () => {
    const client = await createClient(gitAdapter)

    await client.postGraphQL(branch, { query: createNote })

    expect(commitDrafts).toHaveLength(1)
    expect(commitDrafts[0]).not.toHaveProperty('author')
  })

  it('should pass the author to the Git adapter again when committing is repeated after a conflict', async () => {
    gitAdapter.createCommit.mockReset()
    gitAdapter.createCommit
      .mockRejectedValueOnce(
        new GitAdapterError(ErrorCode.CONFLICT, 'Branch has moved'),
      )
      .mockResolvedValueOnce({ commitHash: 'new' })
    const client = await createClient(gitAdapter)

    const result = await client.postGraphQL(
      branch,
      { query: createNote },
      { author },
    )

    expect(result.errors).toBeUndefined()
    expect(gitAdapter.createCommit).toHaveBeenCalledTimes(2)
    for (const [commitDraft] of gitAdapter.createCommit.mock.calls) {
      expect(commitDraft.author).toEqual(author)
    }
  })

  it('should pass the author of a migration to the Git adapter', async () => {
    const client = await createClient(gitAdapter)

    await client.migrate(
      branch,
      () => ({
        entries: [{ ...note, data: { text: 'Changed' }, deletion: false }],
      }),
      { author },
    )

    expect(commitDrafts).toHaveLength(1)
    expect(commitDrafts[0].author).toEqual(author)
  })

  it('should pass the author of removing unknown fields to the Git adapter', async () => {
    const client = await createClient(gitAdapter)

    await client.removeUnknownFields(branch, undefined, { author })

    expect(commitDrafts).toHaveLength(1)
    expect(commitDrafts[0].author).toEqual(author)
  })

  it('should pass no author to the Git adapter if options are given as null', async () => {
    const client = await createClient(gitAdapter)

    const result = await client.postGraphQL(
      branch,
      { query: createNote },
      null as unknown as RequestOptions,
    )

    expect(result.errors).toBeUndefined()
    expect(commitDrafts[0]).not.toHaveProperty('author')
  })

  it('should throw BAD_REQUEST for an author given as null', async () => {
    const client = await createClient(gitAdapter)

    await expect(
      client.postGraphQL(branch, { query: createNote }, {
        author: null,
      } as unknown as RequestOptions),
    ).rejects.toMatchObject({ extensions: { code: 'BAD_REQUEST' } })
    expect(gitAdapter.createCommit).not.toHaveBeenCalled()
  })

  it('should throw BAD_REQUEST before reading the repository for an invalid author', async () => {
    const client = await createClient(gitAdapter)

    await expect(
      client.postGraphQL(
        branch,
        { query: createNote },
        { author: { name: 'Jane', email: '' } },
      ),
    ).rejects.toMatchObject({
      extensions: { code: 'BAD_REQUEST' },
    })
    expect(gitAdapter.getLatestCommitHash).not.toHaveBeenCalled()
    expect(gitAdapter.createCommit).not.toHaveBeenCalled()
  })
})
