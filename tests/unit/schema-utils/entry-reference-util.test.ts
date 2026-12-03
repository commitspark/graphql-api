import { buildSchema, GraphQLObjectType } from 'graphql'
import { EntryData } from '@commitspark/git-adapter'
import { replaceEntryReferences } from '../../../src/graphql/schema-utils/entry-reference-util'

const schema = buildSchema(`directive @Entry on OBJECT

type Article @Entry {
    id: ID!
    title: String
    author: Author
    requiredAuthor: Author!
    coAuthors: [Author!]
    nestedAuthors: [[Author]]
    credits: Credits
    blocks: [Block!]
    related: Content
    parent: Article
}

type Author @Entry {
    id: ID!
    name: String
}

type Credits {
    editor: Author
    credits: Credits
}

union Block = Quote | Text

type Quote {
    by: Author!
}

type Text {
    text: String!
}

union Content = Article | Author`)

const articleType = schema.getType('Article') as GraphQLObjectType

const replace = (data: EntryData): EntryData =>
  replaceEntryReferences(articleType, data, 'old', 'new')

describe('replaceEntryReferences()', () => {
  it.each<[string, EntryData, EntryData]>([
    [
      'a field of an @Entry type',
      { author: { id: 'old' } },
      { author: { id: 'new' } },
    ],
    [
      'a non-null field',
      { requiredAuthor: { id: 'old' } },
      { requiredAuthor: { id: 'new' } },
    ],
    [
      'a list',
      { coAuthors: [{ id: 'other' }, { id: 'old' }] },
      { coAuthors: [{ id: 'other' }, { id: 'new' }] },
    ],
    [
      'a nested list',
      { nestedAuthors: [[{ id: 'old' }, null], [{ id: 'old' }]] },
      { nestedAuthors: [[{ id: 'new' }, null], [{ id: 'new' }]] },
    ],
    [
      'nested embedded objects',
      { credits: { credits: { editor: { id: 'old' } } } },
      { credits: { credits: { editor: { id: 'new' } } } },
    ],
    [
      'a member of a union of types without @Entry',
      { blocks: [{ Quote: { by: { id: 'old' } } }, { Text: { text: 'old' } }] },
      { blocks: [{ Quote: { by: { id: 'new' } } }, { Text: { text: 'old' } }] },
    ],
    [
      'a union of @Entry types',
      { related: { id: 'old' } },
      { related: { id: 'new' } },
    ],
    [
      'a reference to the own type',
      { parent: { id: 'old' } },
      { parent: { id: 'new' } },
    ],
  ])('should replace a reference in %s', (_description, data, expected) => {
    expect(replace(data)).toEqual(expected)
  })

  it('should replace all references in an entry and keep all other data', () => {
    const data = {
      title: 'old',
      author: { id: 'old' },
      requiredAuthor: { id: 'other' },
      credits: { editor: { id: 'old' } },
    }

    expect(replace(data)).toEqual({
      title: 'old',
      author: { id: 'new' },
      requiredAuthor: { id: 'other' },
      credits: { editor: { id: 'new' } },
    })
  })

  it('should keep data under keys that are not fields of the type', () => {
    const data = { unknown: { id: 'old' }, credits: { unknown: { id: 'old' } } }

    expect(replace(data)).toEqual(data)
  })

  it('should keep additional keys of a reference', () => {
    expect(replace({ author: { id: 'old', extra: true } })).toEqual({
      author: { id: 'new', extra: true },
    })
  })

  it('should not change the given data', () => {
    const data = { author: { id: 'old' }, coAuthors: [{ id: 'old' }] }
    const copy = structuredClone(data)

    replace(data)

    expect(data).toEqual(copy)
  })

  it.each<[string, EntryData]>([
    ['null', null],
    ['an empty object', {}],
    ['null values', { author: null, coAuthors: null }],
  ])('should return data with %s unchanged', (_description, data) => {
    expect(replace(data)).toEqual(data)
  })

  it('should throw BAD_REPOSITORY_DATA for a reference without ID', () => {
    expect(() => replace({ author: { name: 'x' } })).toThrow(
      expect.objectContaining({
        extensions: expect.objectContaining({ code: 'BAD_REPOSITORY_DATA' }),
      }),
    )
  })
})
