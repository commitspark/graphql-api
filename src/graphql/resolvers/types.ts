import { RequestContext } from '../../client.ts'
import {
  GraphQLFieldResolver,
  GraphQLNamedType,
  GraphQLTypeResolver,
} from 'graphql'
import { EntryData } from '@commitspark/git-adapter'
import { SearchHit } from '@commitspark/search-adapter'
import { ResolvedValue } from './field-resolvers/types.ts'

export interface CommitInput {
  message?: string | null
  body?: string | null
}

interface QueryMutationResolverContext extends RequestContext {
  type: GraphQLNamedType
}

/**
 * Result of a generated query or mutation: an entry, the entries of a list as separate promises, or an ID or type name.
 */
export type QueryMutationResult = EntryData | Promise<EntryData>[] | string

export type QueryMutationResolver<ResultType> = GraphQLFieldResolver<
  unknown,
  QueryMutationResolverContext,
  {
    id: string
    data?: EntryData
    commit?: CommitInput | null
    expectedVersion?: string | null
    first?: number | null
    offset?: number | null
  },
  Promise<ResultType>
>

export type RenameEntryMutationResolver = GraphQLFieldResolver<
  unknown,
  RequestContext,
  {
    id: string
    newId: string
    expectedVersion?: string | null
    commit?: CommitInput | null
  },
  Promise<string>
>

export type UnionTypeResolver = GraphQLTypeResolver<
  UnionTypeResolverSourceData,
  RequestContext
>

type UnionTypeResolverSourceData = EntryData & {
  id?: string
  __typename: string
}

export type SearchQueryResolver = GraphQLFieldResolver<
  unknown,
  RequestContext,
  { query: string; types?: string[] | null; first?: number | null },
  Promise<SearchHit[]>
>

export type EntryFieldResolver = GraphQLFieldResolver<
  Record<string, unknown>,
  RequestContext,
  Record<string, unknown>,
  ResolvedValue | Promise<ResolvedValue>
>

export type ReferencedByResolver = GraphQLFieldResolver<
  EntryData & { id: string },
  RequestContext,
  Record<string, never>,
  Promise<string[]>
>

export type VersionResolver = GraphQLFieldResolver<
  EntryData & { id: string },
  RequestContext,
  Record<string, never>,
  Promise<string>
>
