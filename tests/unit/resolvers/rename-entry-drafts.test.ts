import { buildSchema } from 'graphql'
import { Entry } from '@commitspark/git-adapter'
import { createRenameEntryDrafts } from '../../../src/graphql/resolvers/rename-entry-drafts'

const schema = buildSchema(`directive @Entry on OBJECT

type Author @Entry {
    id: ID!
    name: String
    mentor: Author
}

type Article @Entry {
    id: ID!
    author: Author
}`)

const jane: Entry = {
  id: 'jane',
  metadata: { type: 'Author' },
  data: { name: 'Jane' },
}
const article: Entry = {
  id: 'article',
  metadata: { type: 'Article' },
  data: { author: { id: 'jane' } },
}
const student: Entry = {
  id: 'student',
  metadata: { type: 'Author' },
  data: { name: 'Student', mentor: { id: 'jane' } },
}

const toMap = (entries: Entry[]) =>
  new Map(entries.map((entry) => [entry.id, entry]))

const createDrafts = (
  entries: Entry[],
  referencingIds: string[],
  newIdReferencingIds: string[] = [],
  newId = 'jane-doe',
) =>
  createRenameEntryDrafts({
    schema,
    entries: toMap(entries),
    id: 'jane',
    newId,
    referencingIds,
    newIdReferencingIds,
  })

describe('createRenameEntryDrafts()', () => {
  it('should delete the entry and create it at the new ID with unchanged data', () => {
    expect(createDrafts([jane], [])).toEqual([
      { ...jane, deletion: true },
      { ...jane, id: 'jane-doe', deletion: false },
    ])
  })

  it('should move an entry without data', () => {
    const empty: Entry = { id: 'jane', metadata: { type: 'Author' } }

    expect(createDrafts([empty], [])).toEqual([
      { ...empty, deletion: true },
      { ...empty, id: 'jane-doe', deletion: false },
    ])
  })

  it('should update the referencing entries in the given order after the moved entry', () => {
    expect(
      createDrafts([article, jane, student], ['article', 'student']),
    ).toEqual([
      { ...jane, deletion: true },
      { ...jane, id: 'jane-doe', deletion: false },
      { ...article, data: { author: { id: 'jane-doe' } }, deletion: false },
      {
        ...student,
        data: { name: 'Student', mentor: { id: 'jane-doe' } },
        deletion: false,
      },
    ])
  })

  it('should update references of the entry to itself in the moved entry', () => {
    const selfReferencing: Entry = {
      ...jane,
      data: { name: 'Jane', mentor: { id: 'jane' } },
    }

    expect(createDrafts([selfReferencing], ['jane'])).toEqual([
      { ...selfReferencing, deletion: true },
      {
        id: 'jane-doe',
        metadata: { type: 'Author' },
        data: { name: 'Jane', mentor: { id: 'jane-doe' } },
        deletion: false,
      },
    ])
  })

  it('should not change the given entries', () => {
    const entries = [article, jane]
    const copy = structuredClone(entries)

    createDrafts(entries, ['article'])

    expect(entries).toEqual(copy)
  })

  it('should throw BAD_USER_INPUT if the new ID is in use', () => {
    expect(() => createDrafts([jane, student], [], [], 'student')).toThrow(
      expect.objectContaining({
        message: 'An entry with id "student" already exists.',
        extensions: expect.objectContaining({
          code: 'BAD_USER_INPUT',
          commitspark: { argumentName: 'newId', argumentValue: 'student' },
        }),
      }),
    )
  })

  it('should throw BAD_USER_INPUT if entries reference the new ID', () => {
    expect(() =>
      createDrafts([jane, article, student], [], ['article', 'student']),
    ).toThrow(
      expect.objectContaining({
        message:
          'ID "jane-doe" is referenced by entries ["article", "student"], although no entry with this ID exists.',
        extensions: expect.objectContaining({
          code: 'BAD_USER_INPUT',
          commitspark: { argumentName: 'newId', argumentValue: 'jane-doe' },
        }),
      }),
    )
  })

  // these cases are not expected, as entries and referencing IDs are determined from the same commit and schema
  it.each<[string, Entry[], string[], string]>([
    ['the entry is missing', [article], [], 'jane'],
    ['a referencing entry is missing', [jane], ['missing'], 'missing'],
    [
      'a referencing entry is of a type that is not in the schema',
      [jane, { id: 'gone', metadata: { type: 'Gone' }, data: {} }],
      ['gone'],
      'gone',
    ],
  ])(
    'should throw INTERNAL_ERROR if %s',
    (_description, entries, referencingIds, fieldValue) => {
      expect(() => createDrafts(entries, referencingIds)).toThrow(
        expect.objectContaining({
          extensions: expect.objectContaining({
            code: 'INTERNAL_ERROR',
            commitspark: { fieldValue },
          }),
        }),
      )
    },
  )
})
