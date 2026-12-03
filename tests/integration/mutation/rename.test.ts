import {
  CommitDraft,
  Entry,
  ErrorCode,
  GitAdapter,
  GitAdapterError,
} from '@commitspark/git-adapter'
import { mock, MockProxy } from 'jest-mock-extended'
import { createClient } from '../../../src'
import { mockEntries } from '../../git-adapter-mock'

describe('"Rename entry" mutation resolver', () => {
  const gitRef = 'myRef'
  const commitHash = 'abcd'
  const postCommitHash = 'ef01'

  const schema = `directive @Entry on OBJECT

type Author @Entry {
    id: ID!
    name: String!
}

type Article @Entry {
    id: ID!
    title: String!
    author: Author
}`

  // version as exposed by the API, which is the hash reported by the mocked Git adapter
  const getVersion = (entry: Entry): string =>
    JSON.stringify({ metadata: entry.metadata, data: entry.data })

  let gitAdapter: MockProxy<GitAdapter>
  let commitDrafts: CommitDraft[]

  const mockRepository = (entries: Entry[]): void => {
    gitAdapter.getLatestCommitHash
      .calledWith(gitRef)
      .mockResolvedValue(commitHash)
    gitAdapter.getSchema.mockResolvedValue(schema)
    mockEntries(gitAdapter, commitHash, entries)
  }

  const rename = async (variables: Record<string, unknown>) =>
    (await createClient(gitAdapter)).postGraphQL(gitRef, {
      query: `mutation ($id: ID!, $newId: ID!, $expectedVersion: String, $commit: _CommitInput) {
        data: _renameEntry(id: $id, newId: $newId, expectedVersion: $expectedVersion, commit: $commit)
      }`,
      variables,
    })

  beforeEach(() => {
    gitAdapter = mock<GitAdapter>()
    commitDrafts = []
    gitAdapter.createCommit.mockImplementation(async (commitDraft) => {
      commitDrafts.push(commitDraft)
      return { commitHash: postCommitHash }
    })
  })

  it('should move an entry without references to the new ID in a single commit', async () => {
    const author: Entry = {
      id: 'jane',
      metadata: { type: 'Author' },
      data: { name: 'Jane' },
    }
    mockRepository([author])

    const result = await rename({ id: 'jane', newId: 'authors/jane' })

    expect(result.errors).toBeUndefined()
    expect(result.data).toEqual({ data: 'authors/jane' })
    expect(result.ref).toBe(postCommitHash)
    expect(commitDrafts).toEqual([
      {
        ref: gitRef,
        parentSha: commitHash,
        entries: [
          { ...author, deletion: true },
          { ...author, id: 'authors/jane', deletion: false },
        ],
        message: 'Rename Author "jane" to "authors/jane"',
      },
    ])
  })

  // the rewriting of references in all field shapes is covered by unit tests
  it('should update referencing entries in the same commit', async () => {
    const author: Entry = {
      id: 'jane',
      metadata: { type: 'Author' },
      data: { name: 'Jane' },
    }
    const article: Entry = {
      id: 'article',
      metadata: { type: 'Article' },
      data: { title: 'Title', author: { id: 'jane' } },
    }
    const unrelated: Entry = {
      id: 'unrelated',
      metadata: { type: 'Article' },
      data: { title: 'Other' },
    }
    mockRepository([article, author, unrelated])

    const result = await rename({ id: 'jane', newId: 'jane-doe' })

    expect(result.errors).toBeUndefined()
    expect(commitDrafts).toHaveLength(1)
    expect(commitDrafts[0].entries).toEqual([
      { ...author, deletion: true },
      { ...author, id: 'jane-doe', deletion: false },
      {
        ...article,
        data: { title: 'Title', author: { id: 'jane-doe' } },
        deletion: false,
      },
    ])
  })

  it('should use the given commit message and body', async () => {
    mockRepository([
      { id: 'jane', metadata: { type: 'Author' }, data: { name: 'Jane' } },
    ])

    const result = await rename({
      id: 'jane',
      newId: 'jane-doe',
      commit: { message: ' My message ', body: 'Details' },
    })

    expect(result.errors).toBeUndefined()
    expect(commitDrafts[0]).toMatchObject({
      message: 'My message',
      body: 'Details',
    })
  })

  it('should make no commit when the new ID equals the ID', async () => {
    mockRepository([
      { id: 'jane', metadata: { type: 'Author' }, data: { name: 'Jane' } },
    ])

    const result = await rename({ id: 'jane', newId: 'jane' })

    expect(result.errors).toBeUndefined()
    expect(result.data).toEqual({ data: 'jane' })
    expect(result.ref).toBe(commitHash)
    expect(gitAdapter.createCommit).not.toHaveBeenCalled()
  })

  it('should make no commit for an unchanged ID that does not follow the rules for new IDs', async () => {
    mockRepository([
      {
        id: 'Jose\u0301',
        metadata: { type: 'Author' },
        data: { name: 'José' },
      },
    ])

    const result = await rename({ id: 'Jose\u0301', newId: 'Jose\u0301' })

    expect(result.errors).toBeUndefined()
    expect(result.data).toEqual({ data: 'Jose\u0301' })
    expect(gitAdapter.createCommit).not.toHaveBeenCalled()
  })

  it('should return NOT_FOUND for an unknown ID', async () => {
    mockRepository([])

    const result = await rename({ id: 'jane', newId: 'jane-doe' })

    expect(result.errors).toMatchObject([
      {
        extensions: {
          code: 'NOT_FOUND',
          commitspark: { argumentName: 'id', argumentValue: 'jane' },
        },
      },
    ])
    expect(result.data).toBeNull()
    expect(gitAdapter.createCommit).not.toHaveBeenCalled()
  })

  // the rules for new IDs are covered by the unit tests of assertValidNewEntryId()
  it('should reject a new ID that does not follow the rules for new IDs', async () => {
    mockRepository([
      { id: 'jane', metadata: { type: 'Author' }, data: { name: 'Jane' } },
    ])

    const result = await rename({ id: 'jane', newId: 'jane:doe' })

    expect(result.errors).toMatchObject([
      {
        extensions: {
          code: 'BAD_USER_INPUT',
          commitspark: { argumentName: 'newId', argumentValue: 'jane:doe' },
        },
      },
    ])
    expect(gitAdapter.createCommit).not.toHaveBeenCalled()
  })

  it('should return CONFLICT when the expected version differs', async () => {
    const author: Entry = {
      id: 'jane',
      metadata: { type: 'Author' },
      data: { name: 'Jane' },
    }
    mockRepository([author])

    const result = await rename({
      id: 'jane',
      newId: 'jane-doe',
      expectedVersion: 'outdated',
    })

    expect(result.errors).toMatchObject([
      {
        extensions: {
          code: 'CONFLICT',
          commitspark: {
            argumentName: 'expectedVersion',
            argumentValue: 'outdated',
          },
        },
      },
    ])
    expect(gitAdapter.createCommit).not.toHaveBeenCalled()
  })

  it('should rename when the expected version matches', async () => {
    const author: Entry = {
      id: 'jane',
      metadata: { type: 'Author' },
      data: { name: 'Jane' },
    }
    mockRepository([author])

    const result = await rename({
      id: 'jane',
      newId: 'jane-doe',
      expectedVersion: getVersion(author),
    })

    expect(result.errors).toBeUndefined()
    expect(gitAdapter.createCommit).toHaveBeenCalledTimes(1)
  })

  it('should not be blocked by existing errors of referencing entries', async () => {
    // "title" is missing, which is an error that exists before the rename
    const article: Entry = {
      id: 'article',
      metadata: { type: 'Article' },
      data: { author: { id: 'jane' } },
    }
    const author: Entry = {
      id: 'jane',
      metadata: { type: 'Author' },
      data: { name: 'Jane' },
    }
    mockRepository([article, author])

    const result = await rename({ id: 'jane', newId: 'jane-doe' })

    expect(result.errors).toBeUndefined()
    expect(commitDrafts[0].entries[2]).toEqual({
      ...article,
      data: { author: { id: 'jane-doe' } },
      deletion: false,
    })
  })

  it('should be blocked by errors of the renamed entry', async () => {
    // "name" is missing, which becomes an error of the entry at its new ID
    mockRepository([{ id: 'jane', metadata: { type: 'Author' }, data: {} }])

    const result = await rename({ id: 'jane', newId: 'jane-doe' })

    expect(result.errors).toMatchObject([
      {
        extensions: {
          code: 'BAD_USER_INPUT',
          commitspark: {
            violations: [{ entryId: 'jane-doe', path: ['name'] }],
          },
        },
      },
    ])
    expect(gitAdapter.createCommit).not.toHaveBeenCalled()
  })

  it('should not be blocked by an existing incompatible reference to the renamed entry', async () => {
    // "author" references an entry that is not an Author, which is an error that exists before the rename
    const article: Entry = {
      id: 'article',
      metadata: { type: 'Article' },
      data: { title: 'Title', author: { id: 'other' } },
    }
    const otherArticle: Entry = {
      id: 'other',
      metadata: { type: 'Article' },
      data: { title: 'Other' },
    }
    mockRepository([article, otherArticle])

    const result = await rename({ id: 'other', newId: 'other-article' })

    expect(result.errors).toBeUndefined()
    expect(commitDrafts[0].entries[2]).toEqual({
      ...article,
      data: { title: 'Title', author: { id: 'other-article' } },
      deletion: false,
    })
  })

  it('should return an error when references to the new ID exist', async () => {
    mockRepository([
      {
        id: 'article',
        metadata: { type: 'Article' },
        data: { title: 'Title', author: { id: 'ghost' } },
      },
      { id: 'jane', metadata: { type: 'Author' }, data: { name: 'Jane' } },
    ])

    const result = await rename({ id: 'jane', newId: 'ghost' })

    expect(result.errors).toMatchObject([
      {
        message:
          'ID "ghost" is referenced by entries ["article"], although no entry with this ID exists.',
        extensions: {
          code: 'BAD_USER_INPUT',
          commitspark: { argumentName: 'newId', argumentValue: 'ghost' },
        },
      },
    ])
    expect(gitAdapter.createCommit).not.toHaveBeenCalled()
  })

  it('should return an error when an entry is of a type that is not in the schema', async () => {
    mockRepository([
      {
        id: 'gone',
        metadata: { type: 'Gone' },
        data: { author: { id: 'jane' } },
      },
      { id: 'jane', metadata: { type: 'Author' }, data: { name: 'Jane' } },
    ])

    const result = await rename({ id: 'jane', newId: 'jane-doe' })

    expect(result.errors).toMatchObject([
      { extensions: { code: 'BAD_REPOSITORY_DATA' } },
    ])
    expect(gitAdapter.createCommit).not.toHaveBeenCalled()
  })

  it('should rename again on the new branch head when the branch has moved', async () => {
    const author: Entry = {
      id: 'jane',
      metadata: { type: 'Author' },
      data: { name: 'Jane' },
    }
    const newArticle: Entry = {
      id: 'article',
      metadata: { type: 'Article' },
      data: { title: 'Title', author: { id: 'jane' } },
    }
    gitAdapter.getSchema.mockResolvedValue(schema)
    gitAdapter.getLatestCommitHash
      .mockResolvedValueOnce('h1')
      .mockResolvedValueOnce('h2')
    mockEntries(gitAdapter, 'h1', [author])
    // an entry referencing the renamed entry was added concurrently
    mockEntries(gitAdapter, 'h2', [newArticle, author])
    gitAdapter.createCommit.mockReset()
    gitAdapter.createCommit
      .mockRejectedValueOnce(
        new GitAdapterError(ErrorCode.CONFLICT, 'Branch has moved'),
      )
      .mockImplementationOnce(async (commitDraft) => {
        commitDrafts.push(commitDraft)
        return { commitHash: 'h3' }
      })

    const result = await rename({ id: 'jane', newId: 'jane-doe' })

    expect(result.errors).toBeUndefined()
    expect(result.ref).toBe('h3')
    expect(commitDrafts).toHaveLength(1)
    expect(commitDrafts[0].parentSha).toBe('h2')
    expect(commitDrafts[0].entries).toEqual([
      { ...author, deletion: true },
      { ...author, id: 'jane-doe', deletion: false },
      {
        ...newArticle,
        data: { title: 'Title', author: { id: 'jane-doe' } },
        deletion: false,
      },
    ])
  })
})
