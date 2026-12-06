# Introduction

[Commitspark](https://commitspark.com) is a set of tools to manage structured data with Git through a GraphQL API.

This library provides the GraphQL API that allows reading and writing structured data (entries) from and to a Git
repository.

Queries and mutations offered by the API are determined by a standard GraphQL type definition file (schema) inside the
Git repository.

Entries (data) are stored using plain YAML text files in the same Git repository. No other data store is needed.

# Installation

There are two common ways to use this library:

1. By making GraphQL calls directly to the library as a code dependency in your own JavaScript / TypeScript /
   Node.js application.

   To do this, simply install the library with

   ```shell
   npm i @commitspark/graphql-api @commitspark/git-adapter
   ```

   `@commitspark/git-adapter` is a peer dependency shared with the Git adapters, so that only one copy is installed. npm
   installs it automatically; other package managers may require installing it explicitly.

2. By making GraphQL calls over HTTP to this library wrapped in a webserver or Lambda function.

   You can find an example Node.js Express web server implementation
   [here](https://github.com/commitspark/example-http-express).

## Installing Git provider support

This library is agnostic to where a Git repository is stored and relies on separate adapters for repository access. To
access a Git repository, use one of the pre-built adapters listed below or build your own using the interfaces
in [this repository](https://github.com/commitspark/git-adapter).

| Adapter                                                             | Description                                                | Install with                                |
|---------------------------------------------------------------------|------------------------------------------------------------|---------------------------------------------|
| [GitHub](https://github.com/commitspark/git-adapter-github)         | Provides support for Git repositories hosted on github.com | `npm i @commitspark/git-adapter-github`     |
| [GitLab (SaaS)](https://github.com/commitspark/git-adapter-gitlab)  | Provides support for Git repositories hosted on gitlab.com | `npm i @commitspark/git-adapter-gitlab`     |
| [Filesystem](https://github.com/commitspark/git-adapter-filesystem) | Provides support for Git repositories in the filesystem    | `npm i @commitspark/git-adapter-filesystem` |

## Installing search support

Searching entries (see [Search](#search)) is optional and relies on a separate search adapter. To enable search, use
the pre-built adapter listed below or build your own using the interfaces
in [this repository](https://github.com/commitspark/search-adapter).

| Adapter                                                                | Description                                                  | Install with                                   |
|------------------------------------------------------------------------|--------------------------------------------------------------|------------------------------------------------|
| [MiniSearch](https://github.com/commitspark/search-adapter-minisearch) | In-memory keyword search with prefix and misspelling support | `npm i @commitspark/search-adapter-minisearch` |

# Building your GraphQL API

Commitspark builds a GraphQL data management API with create, read, update, and delete (CRUD) functionality that is
solely driven by data types you define in a standard GraphQL schema file in your Git repository.

Commitspark achieves this by extending the types in your schema file at runtime with queries, mutations, and additional
helper types.

Let's assume you want to manage information about rocket flights and have already defined the following simple GraphQL
schema in your Git repository:

```graphql
# commitspark/schema/schema.graphql

directive @Entry on OBJECT

type RocketFlight @Entry {
    id: ID!
    vehicleName: String!
    payloads: [Payload!]
}

type Payload {
    weight: Int!
}
```

At runtime, when sending a GraphQL request to Commitspark, these are the queries, mutations, and helper types that are
added by Commitspark to your schema for the duration of request execution:

```graphql
schema {
    query: Query
    mutation: Mutation
}

type Query {
    everyRocketFlight(first: Int, offset: Int): [RocketFlight]
    RocketFlight(id: ID!): RocketFlight
    _typeName(id: ID!): String
}

type Mutation {
    createRocketFlight(id: ID!, data: RocketFlightInput!, commit: _CommitInput): RocketFlight
    updateRocketFlight(
        id: ID!
        data: RocketFlightUpdateInput!
        expectedVersion: String
        commit: _CommitInput
    ): RocketFlight
    deleteRocketFlight(id: ID!, expectedVersion: String, commit: _CommitInput): ID
}

input _CommitInput {
    message: String
    body: String
}

input RocketFlightIdInput {
    id: ID!
}

input RocketFlightInput {
    vehicleName: String!
    payloads: [PayloadInput!]
}

input PayloadInput {
    weight: Int!
}

input RocketFlightUpdateInput {
    vehicleName: String
    payloads: [PayloadInput!]
}

input PayloadUpdateInput {
    weight: Int
}

extend type RocketFlight {
    _referencedBy: [ID!]
    _version: String!
}
```

# Making GraphQL calls

Let's now assume your repository is located on GitHub and you want to query for a single rocket flight.

The code to do so could look like this:

```typescript
import { createAdapter } from '@commitspark/git-adapter-github'
import { createClient } from '@commitspark/graphql-api'

const gitHubAdapter = createAdapter({
    repositoryOwner: process.env.GITHUB_REPOSITORY_OWNER,
    repositoryName: process.env.GITHUB_REPOSITORY_NAME,
    accessToken: process.env.GITHUB_ACCESS_TOKEN,
})

const client = await createClient(gitHubAdapter)

const response = await client.postGraphQL(
    process.env.GIT_BRANCH ?? 'main',
    {
        query: `query ($rocketFlightId: ID!) {
          rocketFlight: RocketFlight(id: $rocketFlightId) {
            vehicleName
            payloads {
              weight
            }
          }
        }`,
        variables: {
            rocketFlightId: 'VA256',
        }
    },
)

const rocketFlight = response.data.rocketFlight
// ...
```

# Technical documentation

## Schema

The schema (i.e. data model) is defined in a single GraphQL type definition text file using the
[GraphQL type system](https://graphql.org/learn/schema/).

The schema file must be located at `commitspark/schema/schema.graphql` inside the Git repository (unless otherwise
configured in your Git adapter).

Commitspark currently supports the following GraphQL types:

* `type`
* `union`
* `enum`
* the built-in scalars `String`, `Int`, `Float`, `Boolean` and `ID`

Directives can be declared and used freely, e.g. to annotate types and fields for other tools.

### Data entries

To denote which data is to be given a unique identity for referencing, Commitspark expects type annotation with
directive `@Entry`:

```graphql
directive @Entry on OBJECT # Important: You must declare this for your schema to be valid

type MyType @Entry {
    id: ID! # Important: Any type annotated with `@Entry` must have such a field
    # ...
}
```

**Note:** As a general guideline, you should only apply `@Entry` to data types that meet one of the following
conditions:

* You want to independently create and query instances of this type
* You want to reference or link to an instance of such a type from multiple other entries

This keeps the number of entries low and performance up.

### Schema validation

Commitspark adds generated types and fields to the schema, e.g. input types, queries and mutations for every `@Entry`
type, and it supports only a subset of GraphQL. To ensure predictable API behavior, Commitspark validates the schema on
every request and rejects an invalid schema with error `BAD_SCHEMA`, listing all problems found. The schema can also be
[validated through the client](#validate) together with all entries, e.g. in a CI pipeline.

A schema is invalid if it uses unsupported GraphQL constructs or if its names collide with names generated by
Commitspark.

### Changing the schema

A Commitspark schema can be changed by modifying the schema file stored in the repository.

It is recommended to update affected entries in the same commit as the schema, either using [`migrate()`](#migrate) or
manually, and to check the repository with [`validate()`](#validate), e.g. in CI before merging.

### Data not matching the schema

Reading a value that does not match the schema fails with error `BAD_REPOSITORY_DATA` at the position of this value in
the response, listing the problem under `extensions.commitspark.violations` (see [Violations](#violations)). As
usual in GraphQL, the value becomes `null` if its type is nullable, otherwise the error propagates to the closest
nullable parent. Values that are not queried do not lead to errors. Excess entry data stored under keys that are not
fields in the schema is ignored and does not prevent reading an entry.

A `null` value in a response can therefore mean that no value is stored or that the stored value cannot be read. API
callers should check the `errors` of a response to tell these apart.

Known upstream issue with version 16 of `graphql` (graphql-js): reading data that does not match the schema can cause an
unhandled promise rejection, which terminates Node.js by default. This happens for a list whose elements have a non-null
type, e.g. `[Item!]`, if an element fails while resolving a referenced entry and a later element fails as well. The
issue is fixed in version 17 of `graphql` ([graphql-js#4643](https://github.com/graphql/graphql-js/pull/4643)). It is
recommended to use `graphql` 17 or to keep data and schema consistent with [`validate()`](#validate).

## Entry storage

Entries, i.e. instances of data types annotated with `@Entry`, are stored as `.yaml` YAML text files inside
folder `commitspark/entries/` in the given Git repository (unless otherwise configured in your Git adapter).

Entry files have the following structure:

```yaml
metadata:
  type: MyType # type as defined in the schema that this entry file represents
data:
#   ... fields of the type as defined in the schema
```

### Entry IDs

The path of an entry file relative to the entry folder excluding file extension constitutes the entry ID. Entry IDs
can contain `/` to place entries in subfolders, however the entry type is always taken from the file's metadata.

Entry IDs are subject to the following rules:

* Entry IDs are case-sensitive
* Entry IDs must map to valid unique file paths within the entries folder
* Never allowed:
  * Characters `\ * " < > : | ?`
  * Control characters
  * File or folder names that start with `.`, as such files and folders are ignored by Commitspark
* Additionally rejected when creating an entry:
  * IDs not in composed Unicode form (NFC)
  * Folder names that end with `.` or a space

Commitspark does not limit the length of entry IDs and does not check whether IDs can be checked out on every operating
system, e.g. IDs that only differ in case, which collide on case-insensitive filesystems, or reserved file names such
as `CON` on Windows.

### Serialization / Deserialization

#### References

References to types annotated with `@Entry` are serialized using a sub-field `id`.

For example, consider this variation of our rocket flight schema above:

```graphql
directive @Entry on OBJECT

type RocketFlight @Entry {
    id: ID!
    operator: Operator
}

type Operator @Entry {
    id: ID!
    fullName: String!
}
```

An entry YAML file for a `RocketFlight` with ID `VA256` referencing an `Operator` with ID `Arianespace` will look
like this:

```yaml
# commitspark/entries/VA256.yaml
metadata:
  type: RocketFlight
data:
  operator:
    id: Arianespace
```

The YAML file of referenced `Operator` with ID `Arianespace` will then look like this:

```yaml
# commitspark/entries/Arianespace.yaml
metadata:
  type: Operator
data:
  fullName: Arianespace SA
```

When this data is deserialized, Commitspark transparently resolves references to other `@Entry` instances, allowing for
retrieval of complex, linked data in a single query such as this one:

```graphql
query {
    RocketFlight(id: "VA256") {
        id
        operator {
            fullName
        }
    }
}
```

This returns the following data:

```json
{
  "id": "VA256",
  "operator": {
    "fullName": "Arianespace SA"
  }
}
```

#### Incoming references

Commitspark automatically determines incoming references to entries at runtime from the data of all entries of the
requested commit.

These incoming references can be queried with the generated field `_referencedBy` that is added to all types annotated
with `@Entry`. The query returns the IDs of all entries referencing an entry, sorted by ID.

#### Unions

In our rocket example, let's assume we want to store information about a rocket's stages. Assuming there are two
different types of rocket motors for a rocket stage, a stage could be modeled as a GraphQL union type `Stage`, allowing
different concrete types `LiquidRocketMotor` or `SolidRocketMotor` to be added to a rocket's `stages` list:

```graphql
directive @Entry on OBJECT

type Rocket @Entry {
    id: ID!
    stages: [Stage!]!
}

union Stage =
    | LiquidRocketMotor
    | SolidRocketMotor

type LiquidRocketMotor {
    fuelTemperature: Int!
}

type SolidRocketMotor {
    fuelMass: Int!
}
```

During serialization, concrete type instances are represented through an additional nested level of data, using the
concrete instance's type name as field name:

```yaml
# commitspark/entries/VA256.yaml
metadata:
  type: Rocket
data:
  stages:
    - LiquidRocketMotor:
        fuelTemperature: 21
    - SolidRocketMotor:
        fuelMass: 200000
```

We can now query for a rocket and its stages like this:

```graphql
query {
    Rocket(id: "VA256") {
        id
        stages {
            __typename
            ... on LiquidRocketMotor {
                fuelTemperature
            }
            ... on SolidRocketMotor {
                fuelMass
            }
        }
    }
}
```

This returns the following schema-conformant result data where the additional level of nesting has been transparently
removed:

```json
{
  "id": "VA256",
  "stages": [
    {
      "__typename": "LiquidRocketMotor",
      "fuelTemperature": 21
    },
    {
      "__typename": "SolidRocketMotor",
      "fuelMass": 200000
    }
  ]
}
```

## Navigating the Git repository

As Commitspark is Git-based, `postGraphQL()`, `getSchema()`, `validate()` and `getEntryChanges()` take arguments that
select the commits to work on by ref. A ref can be a

* branch name,
* tag name (lightweight or annotated), or
* commit hash.

## Reading and writing data

### Queries

The given `ref` is resolved to a commit when request processing starts. All queries in a request read data from this
commit, which is returned as `ref` of the response.

If no entry exists for the ID given to a query by ID, i.e. `<Type>(id)` or `_typeName(id)`, the query returns `null`
together with error `NOT_FOUND`. For `<Type>(id)`, this also applies if the entry with this ID has a different type.

#### Pagination

`every<Type>` returns entries ordered by ID in Unicode code point order. Arguments `first` and `offset` limit the
response to a page, e.g. `everyRocketFlight(first: 20, offset: 40)` returns entries 41 to 60. The Git adapter still
retrieves all entries of the commit, except entries whose content Commitspark has already cached.

To get consistent pages, request later pages with the commit hash returned as `ref` of the first response. As a commit
never changes, such pages neither overlap nor miss entries, and their responses can be cached indefinitely. With a
branch name, pages can overlap or miss entries if the branch changes between requests.

To count entries, query only IDs without `first` or `offset`, e.g. `everyRocketFlight { id }`, with the same commit
hash as the pages.

### Mutations

Mutations work on branch names only, as they append commits to HEAD of the given branch.

#### Validation

Before committing, Commitspark checks the entry as it would be written against the schema. If it does not match, no
commit is made and the mutation fails with error `BAD_USER_INPUT`, listing the problems under
`extensions.commitspark.violations`. This includes stored values of fields not given in an update, e.g. after a field
type change; such a value is fixed by giving the field.

#### Updating entries

`update<Type>` only changes the fields given in `data`, as all fields of its input type `<Type>UpdateInput` are
optional:

* Fields that are not given keep their stored value, and `null` clears a nullable field.
* An object given for a field of an embedded object type, i.e. one without `@Entry`, is merged into the stored object in
  the same way, using input type `<ObjectType>UpdateInput`, which is generated for every object type.
* Lists, unions, and references replace the stored value as a whole, e.g. a list has to be given with all of its
  elements, and a union value with all fields of its member type.

To replace an entry as a whole, give all fields, including all fields of embedded objects, with `null` for fields to
clear.

Data stored under keys that are not fields in the schema is retained at the top level of the entry and inside merged
embedded objects. It is removed together with a value that is replaced or cleared, i.e. inside a list element, a union
value, or an embedded object given as `null`. Otherwise, only [`removeUnknownFields()`](#removeunknownfields) removes
it.

#### Updates without changes

An update that would not change the stored entry file makes no commit, is not validated, and returns the stored entry
with unchanged `_version`. Giving `null` for a field not present in the stored file changes the file.

#### Renaming entries

`_renameEntry(id: ID!, newId: ID!)` moves an entry of any type to a new ID and updates all references to it in the
same commit, then returns the new ID. The new ID must not be in use and follows the same rules as IDs of new entries.

The renamed entry keeps its `_version` unless it references itself, while referencing entries get a new `_version`.

Only problems caused by the rename block the commit, e.g. problems of the renamed entry, but not existing problems of
referencing entries.

The rename is rejected if references to `newId` exist already, or if any entry is of a type that is not in the schema,
as references held by such an entry cannot be updated.

#### Multiple mutations in one request

To guarantee deterministic results, mutations in a request containing multiple mutations are processed sequentially (see
the [official GraphQL documentation](https://graphql.org/learn/queries/#multiple-fields-in-mutations) for details). The
commit internally resolved as branch HEAD for the duration of the request is updated after each successful mutation.

#### Mutations from multiple concurrent requests

Commitspark guards against data loss when a branch is written to concurrently, by Commitspark or other sources, on the
level of entries and of the branch.

Every `@Entry` type has a generated field `_version` that changes whenever the stored entry changes. If the optional
argument `expectedVersion` of `update<Type>`, `delete<Type>` or `_renameEntry` differs from it, the mutation fails with
error `CONFLICT` instead of overwriting changes made in the meantime. Callers that update entries based on a previous
read are recommended to pass the `_version` read with the entry:

```graphql
mutation {
    updateMyEntry(id: "my-id", data: { name: "New name" }, expectedVersion: "<_version as read before>") {
        _version
    }
}
```

Each mutation is validated against the latest commit of the branch, and the Git adapter must only commit if the branch
still points to it. If the branch has moved, the mutation is validated and committed again on the new head, so that
changes to unrelated entries do not cause errors. After three failed attempts, it fails with error `CONFLICT`. How
reliably a moved branch is detected depends on the Git provider; see the documentation of the respective adapter.

#### Commit messages

Mutations accept an optional argument `commit` to describe the commit they create:

* `message` summarizes the change in a single line. A message containing line breaks is rejected with error code
  `BAD_USER_INPUT`. If omitted or empty, a message such as `Update RocketFlight "VA256"` is generated from the
  mutation, type and ID of the entry.
* `body` optionally holds details of the change and may span multiple lines.

Both are trimmed. How message and body are stored depends on the Git adapter, e.g. as commit headline and body.

The application calling this library is responsible for the content of commit messages. Apart from trimming and
rejecting line breaks in `message`, message and body are stored as given, including trailers such as `Co-authored-by`
lines written into the body. An application that passes on input of its own users should therefore decide which content
it accepts.

#### Commit author

By default, the identity the Git adapter commits with is the author of all commits, e.g. the owner of the access token.
To record who made a change, e.g. a user signed in to an editing application through an identity provider, pass option
`author` with `name` and `email` to [`postGraphQL()`](#postgraphql), [`migrate()`](#migrate) or
[`removeUnknownFields()`](#removeunknownfields). That person does not need access to the repository at the Git provider.

The author is deliberately not a mutation argument, so that only the application calling this library decides who is
recorded, e.g. based on its own authentication.

The calling application must pass a name and an email address that are not empty and contain neither `<`, `>` nor line
breaks; neither this library nor the Git adapters check them.

Git adapters that cannot or do not set the author append a trailer with the name and email address of `author` to the
commit message body instead, and the identity they commit with stays the author. How an adapter records the author is
described in its documentation.

### Search

Entries can be searched by text using query `_search` once a search adapter is passed to `createClient()`. How a
search is performed (e.g. keyword search, semantic search or a combination of both) depends on the search adapter
(see [Installing search support](#installing-search-support)).

#### Marking fields as searchable

Only fields explicitly marked with directive `@Searchable` are searchable. The directive must be declared in the
schema and can be used on types and fields:

```graphql
directive @Entry on OBJECT
directive @Searchable on OBJECT | FIELD_DEFINITION

type Article @Entry {
    id: ID!
    title: String @Searchable
    url: String
    seo: Seo
    sections: [Section!]
}

type Seo {
    description: String @Searchable
}

type Section @Searchable {
    heading: String
    body: String
}
```

The following rules apply:

* On a type, the directive makes all fields of type `String` (or a list of `String`) of that type searchable.
* On a field, the directive makes the field searchable. The field must be of type `String` or a list of `String`,
  otherwise the schema is rejected as invalid.
* The directive of a type does not extend to fields of other types used in it. Such types must be marked themselves.
* References to other entries are never followed. Each entry is only searchable by its own data.

#### Search queries

```graphql
query {
    hits: _search(query: "launch window", types: ["Article"], first: 10) {
        entryId
        entryType
        fieldPath
        score
        snippet
    }
}
```

Argument `types` optionally restricts hits to entries of the given entry types. Argument `first` limits the number of
hits (default 10, maximum 100). Each hit identifies the entry by `entryId` and `entryType` and the matching field value
by `fieldPath` (e.g. `title`, `seo.description`, `tags[1]` or `sections[2].body`). Hits are ordered by descending
`score`, which is only meaningful for ordering hits of the same search.

For values within a union, the field path contains the name of the concrete union member type after the union field,
e.g. `blocks[2].TextBlock.body`. The field path therefore matches the structure of the entry data as stored in the
repository and as expected by mutations (see [Unions](#unions)).

Hits are based on the commit returned as `ref` of the search response. To read the entries of hits from exactly this
commit, pass its hash as `ref`.

# Error handling

This library catches known error cases and returns error information for GraphQL calls via the `errors` response field.
The type of error is indicated in error field `extensions.code`, with additional information in error field
`extensions.commitspark` (where available). This allows API callers to determine the cause of errors and take
appropriate action.

Errors that prevent processing a call at all are thrown instead, with the same error fields: an invalid schema
(`BAD_SCHEMA`) and errors of the Git adapter while resolving `ref` or loading the schema. This also applies to
`getSchema()`, `validate()`, `migrate()` and `removeUnknownFields()`, which throw all their errors.

Example GraphQL response with error:

```json
{
  "errors": [
    {
      "message": "No entry with ID \"SOME_UNKNOWN_ID\" exists.",
      "extensions": {
        "code": "NOT_FOUND",
        "commitspark": {
          "argumentName": "id",
          "argumentValue": "SOME_UNKNOWN_ID"
        }
      }
    }
  ]
}
```

## Error codes

The following error codes are returned together with error codes of Git adapters as
documented [here](https://github.com/commitspark/git-adapter) and error codes of search adapters as
documented [here](https://github.com/commitspark/search-adapter):

| Error code            | Description                                                                                  |
|-----------------------|----------------------------------------------------------------------------------------------|
| `BAD_GRAPHQL_REQUEST` | Request cannot be executed, e.g. due to a syntax error or invalid variable values            |
| `BAD_USER_INPUT`      | Invalid input data provided by the caller                                                    |
| `NOT_FOUND`           | Requested resource (entry, type, etc.) does not exist                                        |
| `BAD_REPOSITORY_DATA` | Data in the repository is malformed or invalid according to the schema                       |
| `BAD_SCHEMA`          | Schema definition is malformed or invalid                                                    |
| `IN_USE`              | Entry cannot be deleted because it is referenced by other entries                            |
| `CONFLICT`            | Entry or branch was changed concurrently (see "Mutations from multiple concurrent requests") |
| `INTERNAL_ERROR`      | Internal processing error                                                                    |

## Errors for data not matching the schema

If data does not match the schema, the problems are listed under `extensions.commitspark.violations`, in the same
format as returned by [`validate()`](#violations). For example, reading an entry after field `readingTime` was changed
from type `String` to `Int`, without updating the entry data to match, produces the following error:

```json
{
  "errors": [
    {
      "message": "Entry \"welcome\" does not match the schema: readingTime: Int cannot represent non-integer value: \"5 min\"",
      "extensions": {
        "code": "BAD_REPOSITORY_DATA",
        "commitspark": {
          "typeName": "Article",
          "fieldValue": "welcome",
          "violations": [
            {
              "severity": "ERROR",
              "code": "INVALID_VALUE",
              "message": "Int cannot represent non-integer value: \"5 min\"",
              "path": ["readingTime"],
              "entryId": "welcome",
              "value": "5 min"
            }
          ]
        }
      }
    }
  ]
}
```

# TypeScript API

Tasks are divided as follows:

| Task                                                       | Handled by                                            |
|------------------------------------------------------------|-------------------------------------------------------|
| Reading entries, writing one entry per commit              | GraphQL API, via client function `postGraphQL()`      |
| Validating or migrating all entries, comparing two commits | Other client functions                                |
| Reviewing and approving changes                            | Git provider's platform, e.g. pull requests on GitHub |
| Using the data, e.g. rendering web pages                   | Dedicated tools, not part of Commitspark              |

## createClient()

This function is used to create a Commitspark GraphQL API client instance.

Argument `gitAdapter` expects a Commitspark git adapter instance which is then used by the client to access the
adapter's Git repository.

Optional argument `options` supports the following settings:

* `searchAdapter`: A Commitspark search adapter instance. If set, query `_search` is added to the GraphQL API (see
  [Search](#search)).

## Client

### postGraphQL()

This function is used to make GraphQL requests.

Argument `ref` expects a branch name, tag name or commit hash (see
[Navigating the Git repository](#navigating-the-git-repository)).

Argument `request` expects a conventional GraphQL query and supports query variables as well as introspection. Errors
are returned in field `errors` of the response (see [Error handling](#error-handling)).

Optional argument `options` takes the `author` of commits made by mutations of the request (see
[Commit author](#commit-author)).

### getSchema()

This function allows retrieving the GraphQL schema extended by Commitspark as a string.

Compared to schema data obtained through GraphQL introspection, the schema returned by this function also includes
directive declarations and annotations, allowing for development of additional tools that require this information.

Argument `ref` expects a branch name, tag name or commit hash (see
[Navigating the Git repository](#navigating-the-git-repository)).

### validate()

This function checks the schema and, if the schema is valid, all entries against the schema. All problems found are
returned in a list.

Argument `ref` expects a branch name, tag name or commit hash (see
[Navigating the Git repository](#navigating-the-git-repository)).

A validation result holds the commit hash that was checked in `ref` and a list of `violations`.

#### Violations

Each violation has a `code`, a `severity`, a `message`, the `entryId` of the affected entry (not set for problems of the
schema) and the `path` of the affected value within the entry data, e.g. `['sections', 2, 'Hero', 'headline']`.
`ERROR` means that the affected data cannot be read or written, `WARNING` that it is ignored when reading and retained
by updates.

Violations that concern a stored value hold it as `value`, exactly as stored, including `null`. If nothing is stored,
`value` is not set.

| Violation code           | Severity  | Description                                                                |
|--------------------------|-----------|----------------------------------------------------------------------------|
| `INVALID_SCHEMA`         | `ERROR`   | The schema is malformed or invalid                                         |
| `UNKNOWN_ENTRY_TYPE`     | `ERROR`   | The type of an entry is not a type with directive `@Entry` in the schema   |
| `INVALID_VALUE`          | `ERROR`   | A value does not match its field, e.g. a missing value of a non-null field |
| `DANGLING_REFERENCE`     | `ERROR`   | A reference points to an entry that does not exist                         |
| `INCOMPATIBLE_REFERENCE` | `ERROR`   | A reference points to an entry of a type that the field does not permit    |
| `UNKNOWN_FIELD`          | `WARNING` | Data is stored under a key that is not a field in the schema               |

#### CI pipeline validation example

Example of a check that fails on errors and warnings, run on the checked-out commit with the
[filesystem adapter](https://github.com/commitspark/git-adapter-filesystem), which also accepts `HEAD` as `ref`:

```typescript
const result = await client.validate('HEAD')
for (const violation of result.violations) {
  console.log(violation.severity, violation.entryId ?? '', violation.path.join('.'), violation.message)
}
process.exitCode = result.violations.length > 0 ? 1 : 0
```

### getEntryChanges()

This function lists the entries that differ between two commits, e.g. to update only the changed entries in a search
index after a push.

Arguments `fromRef` and `toRef` expect a branch name, tag name or commit hash each (see
[Navigating the Git repository](#navigating-the-git-repository)). Only the content of the two commits is compared, not
the history between them, so the result is also correct after reverts and force pushes, as long as the commit of
`fromRef` still exists.

The result holds the commit hashes the refs resolved to in `from` and `to`, and the changed entries in `changes`,
ordered by ID. Each change has the entry `id`, a `kind` (`ADDED`, `MODIFIED` or `DELETED`), the entry `type` at `to` and
the `previousType` at `from`. `type` is `null` for deleted entries and `previousType` is `null` for added entries.

An entry counts as changed if the content of its file differs, including formatting-only changes, but not if only
entries it references changed. If an entry is displayed with data of entries it references, e.g. an article page with
the name of its author, query `_referencedBy` of the changed entries to find the entries to update.

To find out whether the schema changed, compare the results of [`getSchema()`](#getschema) for both commits.

Example of a sync to a search index that keeps one index per entry type:

```typescript
const { to, changes } = await client.getEntryChanges(lastSyncedHash, 'main')
for (const { id, type, previousType } of changes) {
  if (previousType !== null && previousType !== type) {
    await searchIndex.remove(previousType, id) // entry deleted or its type changed
  }
  if (type !== null) {
    await searchIndex.put(type, id, await readEntry(to, type, id)) // reads with postGraphQL(to, ...)
  }
}
lastSyncedHash = to
```

Reading with `to` and passing it as `fromRef` of the next call ensures that no change is missed if the branch moves
during the sync.

### migrate()

This function changes the schema and any number of entries in a single commit. This goes beyond what the GraphQL
mutations offer, e.g. to change the schema together with a large number of affected entries, or to create entries that
reference each other through non-null fields.

Argument `branch` expects a branch name.

Argument `migration` expects a function that receives a snapshot of the branch head and returns all changes to commit:

* The snapshot holds the commit hash in `ref`, the schema as stored in the schema file in `schema` and all entries as
  stored in `entries`, keyed by entry ID, including entries of types that are not in the schema. Changing the snapshot
  has no effect.
* The returned `entries` hold each entry to write with its complete content as it is to be stored, or with `deletion`
  set to `true` to delete it. Entries whose content does not change are ignored.
* An optional returned `schema` replaces the schema in the schema file.
* An optional returned `commit` describes the commit (see [Commit messages](#commit-messages)). If no message is given,
  `Apply migration` is used.

Before committing, the resulting repository state is validated. If the schema changes, all entries must match the new
schema. If the schema does not change, errors that already exist at the branch head are ignored and only errors caused
by the migration prevent the commit, so that existing problems, e.g. an entry left with a missing required field by an
earlier schema change, do not block a migration. If the result has errors, nothing is committed and `BAD_USER_INPUT` is
thrown with all problems under `extensions.commitspark.violations`. New entry IDs must follow the
[rules for entry IDs](#entry-ids).

If the branch moves before committing, `migration` is run again on the new branch head, up to three times in total
(see [Mutations from multiple concurrent requests](#mutations-from-multiple-concurrent-requests)). The function must
therefore only depend on the snapshot.

Optional argument `options` takes the `author` of the commit (see [Commit author](#commit-author)).

`migrate()` returns the hash of the new commit in `ref`, or the hash of the snapshot if nothing changed.

It is recommended to write idempotent migration functions, i.e. functions that change nothing when run on their own
result, so that they can safely be run again, e.g. after entries that were not migrated yet are merged into a branch.

#### Migration example

In this example of an idempotent migration function, field `author: String` of type `Article` is turned into a reference
to new entries of type `Author`. The parser of library `graphql` is only used to locate the field independent of the
formatting of the schema. The schema itself is modified by string operations instead of printing the changed syntax tree
with `print()`, which would discard comments and formatting of the schema file. To be idempotent, the migration function
only changes the schema if it was not changed before, only changes articles whose author is still a string, and reuses
existing author entries:

```typescript
import { EntryDraft, MigrationFn } from '@commitspark/graphql-api'
import { Kind, parse } from 'graphql'

const AUTHOR_TYPE = `type Author @Entry {
    id: ID!
    name: String!
}
`

function changeSchema(schema: string): string {
  const article = parse(schema).definitions.find(
    (definition) => definition.kind === Kind.OBJECT_TYPE_DEFINITION && definition.name.value === 'Article',
  )
  const field =
    article?.kind === Kind.OBJECT_TYPE_DEFINITION
      ? article.fields?.find((candidate) => candidate.name.value === 'author')
      : undefined
  if (field?.type.kind !== Kind.NAMED_TYPE || field.type.loc === undefined) {
    throw new Error('Field "Article.author" not found.')
  }
  if (field.type.name.value === 'Author') {
    return schema // already migrated
  }
  if (field.type.name.value !== 'String') {
    throw new Error(`Field "Article.author" has unexpected type "${field.type.name.value}".`)
  }
  const { start, end } = field.type.loc
  return `${schema.slice(0, start)}Author${schema.slice(end)}\n${AUTHOR_TYPE}`
}

const toId = (name: string) =>
  'authors/' + name.normalize('NFC').toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')

const extractAuthors: MigrationFn = (snapshot) => {
  const entries: EntryDraft[] = []
  const newAuthorIds = new Set<string>()
  for (const entry of snapshot.entries.values()) {
    const name = entry.data?.author
    if (entry.metadata.type !== 'Article' || typeof name !== 'string') {
      continue // not an article, or already migrated
    }
    const data = { ...entry.data }
    if (name.trim() === '') {
      delete data.author
    } else {
      const authorId = toId(name)
      const existingAuthor = snapshot.entries.get(authorId)
      if (existingAuthor === undefined && !newAuthorIds.has(authorId)) {
        newAuthorIds.add(authorId)
        entries.push({ id: authorId, metadata: { type: 'Author' }, data: { name }, deletion: false })
      } else if (existingAuthor !== undefined && existingAuthor.metadata.type !== 'Author') {
        throw new Error(`Entry "${authorId}" already exists and is not an author.`)
      }
      data.author = { id: authorId }
    }
    entries.push({ ...entry, data, deletion: false })
  }
  return {
    schema: changeSchema(snapshot.schema),
    entries,
    commit: { message: 'Turn article authors into Author entries' },
  }
}

await client.migrate('migrate/authors', extractAuthors)
```

Errors thrown by the migration function are passed on unchanged and nothing is committed. Running the migration on a
separate branch allows checking the result, e.g. with [`validate()`](#validate) in CI, and reviewing it before merging.

### removeUnknownFields()

This function removes all data stored under keys that are not fields in the schema (violation code `UNKNOWN_FIELD`)
and all metadata except the entry type from the entries of a branch, in a single commit.

Argument `branch` expects a branch name. Optional argument `options` takes `commit`, which describes the commit (see
[Commit messages](#commit-messages)), and the `author` of the commit (see [Commit author](#commit-author)). If no
message is given, `Remove unknown fields` is used.

The function returns the hash of the new commit in `ref`, or the hash of the branch head if nothing was removed.

# License

The code in this repository is licensed under the permissive ISC license (see [LICENSE](LICENSE)).
