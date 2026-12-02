import {
  CommitDraft,
  Entry,
  EntryMetadata,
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
    mentor: Author
}

type Article @Entry {
    id: ID!
    title: String!
    author: Author
    coAuthors: [Author!]
    credits: Credits
    blocks: [Block!]
    related: Content
}

type Credits {
    editor: Author
}

union Block = Quote | Text

type Quote {
    by: Author!
}

type Text {
    text: String!
}

union Content = Article | Author

type Tag @Entry {
    id: ID!
    label: String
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

  it('should update references in all fields of referencing entries and retain all other data', async () => {
    const author: Entry = {
      id: 'jane',
      metadata: { type: 'Author' },
      data: { name: 'Jane' },
    }
    const article: Entry = {
      id: 'article',
      metadata: { type: 'Article', custom: 'kept' } as EntryMetadata,
      data: {
        title: 'Title',
        author: { id: 'jane' },
        coAuthors: [{ id: 'john' }, { id: 'jane' }],
        credits: { editor: { id: 'jane' } },
        blocks: [{ Quote: { by: { id: 'jane' } } }, { Text: { text: 'jane' } }],
        related: { id: 'jane' },
        unknownKey: { id: 'jane' },
      },
    }
    const student: Entry = {
      id: 'student',
      metadata: { type: 'Author' },
      data: { name: 'Student', mentor: { id: 'jane' } },
    }
    const unrelated: Entry = {
      id: 'unrelated',
      metadata: { type: 'Article' },
      data: { title: 'Other', author: { id: 'john' } },
    }
    const john: Entry = {
      id: 'john',
      metadata: { type: 'Author' },
      data: { name: 'John' },
    }
    mockRepository([article, author, john, student, unrelated])

    const result = await rename({ id: 'jane', newId: 'jane-doe' })

    expect(result.errors).toBeUndefined()
    expect(result.data).toEqual({ data: 'jane-doe' })
    expect(commitDrafts).toHaveLength(1)
    expect(commitDrafts[0].entries).toEqual([
      { ...author, deletion: true },
      { ...author, id: 'jane-doe', deletion: false },
      {
        ...article,
        data: {
          title: 'Title',
          author: { id: 'jane-doe' },
          coAuthors: [{ id: 'john' }, { id: 'jane-doe' }],
          credits: { editor: { id: 'jane-doe' } },
          blocks: [
            { Quote: { by: { id: 'jane-doe' } } },
            { Text: { text: 'jane' } },
          ],
          related: { id: 'jane-doe' },
          // keys that are not fields of the type are not references
          unknownKey: { id: 'jane' },
        },
        deletion: false,
      },
      {
        ...student,
        data: { name: 'Student', mentor: { id: 'jane-doe' } },
        deletion: false,
      },
    ])
  })

  it('should update references of an entry to itself', async () => {
    const author: Entry = {
      id: 'jane',
      metadata: { type: 'Author' },
      data: { name: 'Jane', mentor: { id: 'jane' } },
    }
    mockRepository([author])

    const result = await rename({ id: 'jane', newId: 'jane-doe' })

    expect(result.errors).toBeUndefined()
    expect(commitDrafts[0].entries).toEqual([
      { ...author, deletion: true },
      {
        id: 'jane-doe',
        metadata: { type: 'Author' },
        data: { name: 'Jane', mentor: { id: 'jane-doe' } },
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

  it('should return an error when the new ID is in use', async () => {
    mockRepository([
      { id: 'jane', metadata: { type: 'Author' }, data: { name: 'Jane' } },
      { id: 'john', metadata: { type: 'Author' }, data: { name: 'John' } },
    ])

    const result = await rename({ id: 'jane', newId: 'john' })

    expect(result.errors).toMatchObject([
      {
        message: 'An entry with id "john" already exists.',
        extensions: {
          code: 'BAD_USER_INPUT',
          commitspark: { argumentName: 'newId', argumentValue: 'john' },
        },
      },
    ])
    expect(gitAdapter.createCommit).not.toHaveBeenCalled()
  })

  it.each([
    ['a character that is never allowed', 'jane:doe'],
    ['a folder name ending with "."', 'authors./jane'],
    ['decomposed Unicode', 'José'],
  ])('should reject a new ID with %s', async (_description, newId) => {
    mockRepository([
      { id: 'jane', metadata: { type: 'Author' }, data: { name: 'Jane' } },
    ])

    const result = await rename({ id: 'jane', newId })

    expect(result.errors).toMatchObject([
      {
        extensions: {
          code: 'BAD_USER_INPUT',
          commitspark: { argumentName: 'newId', argumentValue: newId },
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

  it('should rename an entry without data', async () => {
    const tag: Entry = { id: 'tag', metadata: { type: 'Tag' } }
    mockRepository([tag])

    const result = await rename({ id: 'tag', newId: 'tags/tag' })

    expect(result.errors).toBeUndefined()
    expect(commitDrafts[0].entries).toEqual([
      { ...tag, deletion: true },
      { ...tag, id: 'tags/tag', deletion: false },
    ])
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
