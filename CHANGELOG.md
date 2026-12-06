# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Add option `author` to `postGraphQL()`, `migrate()` and `removeUnknownFields()`, so that the person who made a change
  is recorded in commits, e.g. a user of an editing application who has no access to the repository at the Git provider;
  the calling application sets the author instead of a mutation argument, so that its end users cannot choose who is
  recorded

### Changed

- Pass the commit description of `removeUnknownFields()` as `commit` in an options object instead of as second argument,
  e.g. `removeUnknownFields(branch, { commit: { message } })`, so that it can be combined with option `author` without
  passing `undefined` for an unused argument
- Declare `@commitspark/git-adapter` as peer dependency instead of dependency, so that a project installs a single copy
  shared with the Git adapter and incompatible versions fail at installation; package managers that do not install peer
  dependencies automatically require installing it explicitly

## [2.0.0-beta.11] - 2026-12-03

### Added

- Add client function `getEntryChanges()` that lists the entries added, modified or deleted between two commits, e.g.
  to update only changed entries in a search index
- Add mutation `_renameEntry` that moves an entry of any type to a new ID and updates all references to it in a single
  commit

### Changed

- Upgrade to @commitspark/git-adapter 2.0.0-beta.9
- Leave out the ID of the referenced entry from the message of violation `INCOMPATIBLE_REFERENCE`, as it is contained
  in the violation's `value`, so that the violation stays the same when the referenced entry gets a new ID

## [2.0.0-beta.10] - 2026-11-26

### Added

- Add arguments `first` and `offset` to `every<Type>`, so that entries can be read in pages; pages requested with the
  same commit hash are consistent, as a commit never changes

### Changed

- Order entries of `every<Type>` by ID instead of in the order of the Git adapter, so that the order is stable and
  pages are well-defined; IDs are compared by Unicode code point, which also applies to `_referencedBy` and violations
- Fail reads with `BAD_REPOSITORY_DATA` if an entry file has a name that is no valid entry ID or an entry has no type,
  instead of with `BAD_REQUEST` or an internal error, so that the error points to the repository
- Upgrade to @commitspark/git-adapter 2.0.0-beta.8

## [2.0.0-beta.9] - 2026-11-22

### Added

- Add `migrate()` to the client, which commits changes of the schema and of any number of entries computed from a
  snapshot of a branch in a single validated commit, so that e.g. a field can be renamed in the schema and in all
  entries at once, and entries that reference each other can be created
- Add `removeUnknownFields()` to the client, which removes data under keys that are not fields in the schema and
  metadata other than the entry type in a single commit, so that such data can be cleaned up explicitly

### Changed

- Use input type `<Type>UpdateInput` with all fields optional for `update<Type>` instead of `<Type>Input`, so that an
  update only needs to give the fields to change; operations declaring a variable of type `<Type>Input` for
  `update<Type>` must change it to `<Type>UpdateInput`
- Generate `<Type>UpdateInput` for every object type; schemas defining e.g. types `Product` and `ProductUpdate`, or a
  type named `<Type>UpdateInput`, are therefore rejected with `BAD_SCHEMA` and must rename a type
- Merge objects given for fields of an embedded object type in `update<Type>` into the stored object instead of
  replacing it, so that fields of embedded objects that are not given are no longer removed; lists, unions, and
  references are still replaced as a whole
- Make no commit for `update<Type>` if the stored entry file would not change, e.g. if no fields or only stored values
  are given, so that the history does not fill with commits without changes; such an update returns the stored entry
  without checking it against the schema, as nothing is written
- Reject data of `create<Type>` and `update<Type>` that gives the placeholder field `_` of an input type without fields
  with `BAD_USER_INPUT` instead of writing it into the entry
- Retain metadata other than the entry type when updating an entry instead of removing it, so that data is only
  removed explicitly with `removeUnknownFields()`
- Reject IDs of new entries that are not in composed Unicode form (NFC) or have a folder name ending with `.` or a
  space, so that an ID has a single spelling and folder names are not changed by Windows, which removes such characters
- Upgrade to @commitspark/git-adapter 2.0.0-beta.5

## [2.0.0-beta.8] - 2026-11-13

### Added

- Support version 17 of peer dependency `graphql` in addition to version 16, so that the library can be used in
  applications that use `graphql` 17

### Changed

- Execute GraphQL requests with graphql-js instead of Apollo Server, so that requests are faster and fewer dependencies
  are installed
- Report request errors that prevent execution, e.g. syntax errors, validation errors or invalid variable values, with
  error code `BAD_GRAPHQL_REQUEST` instead of Apollo Server's codes `GRAPHQL_PARSE_FAILED`,
  `GRAPHQL_VALIDATION_FAILED`, `OPERATION_RESOLUTION_FAILURE`, `BAD_REQUEST` and, for invalid variable values,
  `BAD_USER_INPUT`, so that all error codes are defined by Commitspark
- Report unexpected errors with error code `INTERNAL_ERROR` instead of `INTERNAL_SERVER_ERROR`, so that a single code
  is used for internal errors
- Allow introspection and never include stack traces in errors, independent of environment variable `NODE_ENV`, so that
  the API behaves the same in every environment
- Throw errors of the Git adapter while resolving `ref` as GraphQL error with the adapter's error code in
  `extensions.code`, like other errors of the Git adapter, instead of the adapter's error as is
- Replace type `ApolloExecuteOperationRequest` of argument `request` of `postGraphQL()` with `GraphQLRequest`, which
  supports `query`, `operationName` and `variables`

### Removed

- Remove dependency `@apollo/server`

## [2.0.0-beta.7] - 2026-11-12

### Added

- Add the stored value as `value` to violations that concern a stored value, in errors and in `validate()`, so that an
  invalid value can be shown and corrected instead of being lost, e.g. in an editor, and data stored under a key that
  is not a field in the schema can be moved to another field

### Changed

- Generate list queries as `every<Type>: [<Type>]` instead of `[<Type>!]`, so that an entry that cannot be read only
  nulls its own element and reports its own error instead of nulling the whole list
- Generate `_typeName` as nullable `String` and `_search` as nullable list, so that an unknown ID or a search error only
  nulls this field instead of the data of the whole response
- Generate `_referencedBy` as nullable list, so that incoming references that cannot be determined, e.g. due to an entry
  of a type unknown to the schema, only null this field instead of the whole entry
- Report entry data that does not match the schema as error of the affected field or list element instead of failing
  the whole entry, so that, as usual in GraphQL, only this value becomes `null` if its type is nullable and values that
  are not queried do not lead to errors
- Report violations in `validate()` and in errors at the path of the affected value, e.g. at `title` for a missing value
  of field `title` instead of at the object containing it, and at the field holding a reference instead of at its `id`
- Report a single value stored for a list field as invalid in `validate()`, as reading it fails

### Fixed

- Null only the failing element of a list with nullable elements, e.g. a reference to an entry that cannot be read,
  instead of the whole list or its parent, as GraphQL does for list elements

## [2.0.0-beta.6] - 2026-11-12

### Added

- Add client function `validate()` that checks the schema and all entries against the schema and reports all problems
  found, so that a repository can be checked after changing the schema, e.g. in CI

### Changed

- Fail reading an entry that does not match the schema with `BAD_REPOSITORY_DATA` and list all its problems in the
  error, so that reads behave the same for all kinds of mismatches and match the result of `validate()`
- Fail reading an entry with a missing non-null list instead of returning an empty list, consistent with other missing
  non-null values
- Fail reading a reference to an entry of a type that the field does not permit instead of returning that entry's data
- Validate the resulting entry against the schema before committing a create or update mutation and fail with
  `BAD_USER_INPUT` without committing if it does not match, so that mutations cannot write entries that fail to read;
  errors list all problems under `violations` instead of naming a single field
- Reject schemas with interfaces, `input` types, custom scalars, field arguments, schema definitions or type extensions
  with `BAD_SCHEMA`, as these constructs were silently ignored or led to an invalid generated schema
- Reject schemas with type or field names that collide with names generated by Commitspark with `BAD_SCHEMA` instead
  of silently merging definitions or failing with an unspecific error
- Report all problems of an invalid schema in error `BAD_SCHEMA` and in `validate()` instead of only the first one of
  each kind, and fail with `BAD_SCHEMA` instead of an unspecific error if the schema cannot be parsed
- Stop generating input type `<Union>IdInput` for unions whose members do not have directive `@Entry`, as no field
  uses it, so that its name no longer collides with user types

## [2.0.0-beta.5] - 2026-11-11

### Added

- Add field `_version` to every `@Entry` type and optional argument `expectedVersion` to update and delete mutations,
  so that saving an entry fails with `CONFLICT` instead of overwriting changes made since the entry was read
- Repeat a mutation against the new branch head, up to three attempts in total, when another commit was added to the
  branch in the meantime, so that concurrent changes to unrelated entries do not cause errors

### Changed

- Replace mutation argument `commitMessage` with `commit: { message, body }`, so that commits can explain a change in a
  body in addition to the single-line message; messages containing line breaks are rejected with `BAD_USER_INPUT`
- Reject schemas with `@Entry` types that have no field `id` of type `ID!` with error `BAD_SCHEMA`
- Print each argument of generated mutations on its own line, so that argument descriptions in the schema are readable
- Omit the declaration `directive @oneOf` from the generated schema, as `@oneOf` is built into `graphql` since 16.9
- Require peer dependency `graphql` in version `^16.11.0`, which `@apollo/server` already required, instead of
  declaring support for versions 14 to 17
- Require Node.js 22.18 or newer, as required by the upgraded `@graphql-tools` packages, and declare it in `engines`
- Upgrade to @commitspark/git-adapter 2.0.0-beta.4

### Fixed

- Return errors of Git adapters during commits with their error code, e.g. `CONFLICT` or `FORBIDDEN`, instead of
  `INTERNAL_ERROR`
- Allow writing fields of type `ID` other than the entry ID, e.g. `sku: ID` or `id` of an embedded type, which were
  missing from generated input types
- Generate a commit message such as `Update MyType "my-id"` if none is given, instead of adapter-specific messages
  (`-`, `undefined`) or failing commits
- Export `ErrorCode` as a regular enum instead of a `const enum`, so that it can be used at runtime, e.g. in
  `error.extensions.code === ErrorCode.CONFLICT`

## [2.0.0-beta.4] - 2026-10-14

### Added

- Add field `_referencedBy` to every `@Entry` type, returning the IDs of all entries referencing the entry
- Permit `/` in entry IDs to store entries in subfolders of the entry folder, e.g. `blog/2024/hello`

### Changed

- Publish separate type declarations for the ESM and CJS builds and reference them per condition in `exports` of
  `package.json`, so that TypeScript projects that import this package from ESM code with `moduleResolution` set to
  `node16` or `nodenext` receive correct types. Type declarations are no longer located in `dist/types`.
- Determine incoming references from the data of all entries of a commit instead of storing them in metadata field
  `referencedBy` of referenced entries. Mutations no longer modify referenced entries, and an existing field
  `referencedBy` is ignored and removed from an entry when the entry is next written.
- Return error `BAD_REPOSITORY_DATA` when deleting an entry or querying `_referencedBy` while an entry of the commit has
  a type that is not an `@Entry` type of the schema or data that does not match the schema
- Reject entry IDs on creation that are empty, start or end with `/`, contain `//` or contain segments starting with
  `.`, using `validateEntryId()` of `@commitspark/git-adapter`
- Upgrade to @commitspark/git-adapter 2.0.0-beta.2

### Fixed

- Treat fields referencing an entry of the same type as the containing entry (e.g. `manager: Person` in type `Person`)
  as references instead of embedded data, so that these references are validated and prevent deletion

## [2.0.0-beta.3] - 2026-10-02

No user-facing changes.

## [2.0.0-beta.2] - 2026-09-25

### Added

- Add query `_search` for searching entries by text using a search adapter passed to `createClient()`
- Add directive `@Searchable` to explicitly mark types and fields as searchable

## [2.0.0-beta.1] - 2026-09-24

### Changed

- Cache entry content by content hash across commits so that only changed entries are retrieved from Git adapters
  after a commit changes
- Upgrade to @commitspark/git-adapter 2.0.0-beta.1, which requires Git adapters of major version 2

## [1.0.0] - 2026-02-27

### Changed

- Upgrade to @commitspark/git-adapter 1.0.0

## [1.0.0-beta.9] - 2026-02-26

### Fixed

- Fix broken reference evaluation on mutating entries with non-null fields

## [1.0.0-beta.8] - 2026-02-26

### Fixed

- Fix resolver mutating immutable cache data when updating reference

### Changed

- Upgrade to @commitspark/git-adapter 0.30.0

## [1.0.0-beta.7] - 2026-02-19

### Fixed

- Fix GraphQL bundling issues caused by inconsistent imports
- Fix incorrect ESM build configuration leading to broken build output

### Changed

- Upgrade Apollo Server to minimum version 5.2 to include Turbopack build fix and latest security fixes

## [1.0.0-beta.6] - 2025-11-28

### Changed

- Ensure single adapter call when GraphQL request contains multiple queries
- Ensure all adapter errors are re-thrown as GraphQLError
- Upgrade dependencies

## [1.0.0-beta.5] - 2025-11-25

### Added

- Internal caching of entries and schema per Git ref to increase performance

### Changed

- Upgrade dependencies

## [1.0.0-beta.4] - 2025-11-12

### Added

- Expose GitAdapterErrors as GraphQLErrors to enable consistent error handling for callers

## [1.0.0-beta.3] - 2025-11-08

### Changed

- Restrict Apollo Server to version 5.0 due to build failures introduced by 5.1 when using this library in Next.js
  (see [apollographql/apollo-server #8159](https://github.com/apollographql/apollo-server/issues/8159))
- Upgrade to `@commitspark/git-adapter` 0.20.0

## [1.0.0-beta.2] - 2025-11-07

### Changed

- Expose errors explicitly and with metadata
- Rename generated `all...` queries to `every...` to avoid having to pluralize entry type names

## [1.0.0-beta.1] - 2025-11-05

### Changed

- Refactor implementation to drop dependency injection pattern
- Rename main entry point `getApiService()` to `createClient()` to better match purpose
- Move `gitAdapter` argument into `createClient()`
- Remove query `_all...Meta` in favor of future pagination support

## [0.90.0] - 2025-09-07

### Changed

- Upgrade to supported Apollo Server 5
- Upgrade dependencies

## [0.81.2] - 2025-04-16

### Changed

- Improve library exports

## [0.81.1] - 2025-04-16

### Fixed

- Fix incorrect types export

### Changed

- Improve library exports

## [0.81.0] - 2025-04-13

### Changed

- Refactor library packaging to support ESM and CJS
- Clean up dependencies and relax version constraints

## [0.80.0] - 2025-03-19

### Changed

- Rewrite README for clarity
- Remove superfluous `DeletionResult` type and replace with `ID` scalar in order to simplify API
- Rename mutation `message` argument to `commitMessage` for more intuitive API use
- Make mutation `data` argument non-null for more intuitive API use

## [0.12.0] - 2025-03-17

### Changed

- Stop transforming field name case for concrete union types so that relationship to concrete type is more clear in
  serialized data
- Upgrade dependencies

## [0.11.1] - 2024-12-29

### Added

- Export API response types

### Changed

- Upgrade dependencies

## [0.11.0] - 2024-08-17

### Changed

- Upgrade to `@commitspark/git-adapter` 0.13.0

## [0.10.0] - 2024-06-15

### Added

- Add referential integrity by tracking and validating references between entries
- Add support of partial updates

### Fixed

- [#18](https://github.com/commitspark/graphql-api/issues/18), [#25](https://github.com/commitspark/graphql-api/issues/25)
  Fix handling of entries that only have an `id` field

### Changed

- Return default data where possible when entry data is incomplete
- Improve content retrieval performance

## [0.9.4] - 2023-11-14

### Fixed

- Fix invalid schema built when running under Next.js 14

## [0.9.3] - 2023-09-06

### Fixed

- Fix failure to resolve array of non-@Entry union types that is null

### Changed

- Update dependencies

## [0.9.2] - 2023-07-22

### Fixed

- Fix documentation to match implementation
- Fix missing numeric character permission in entry ID validation regex

## [0.9.1] - 2023-07-09

### Fixed

- Fix broken NPM package build

## [0.9.0] - 2023-07-09

### Changed

- Improve schema formatting
- Expose entry ID as argument of "create" mutation instead of automatic ID generation
- Check ID of entry before executing an update, delete mutation
- Update dependencies

### Fixed

- [#32](https://github.com/commitspark/graphql-api/issues/32) Fix memory leak triggered by API calls

## [0.8.0] - 2023-06-17

### Fixed

- [#26](https://github.com/commitspark/graphql-api/issues/26) Querying optional reference field with null value causes
  exception

## [0.7.0] - 2023-05-12

### Changed

- Rename organization
- Remove deprecated code

## [0.6.1] - 2023-05-07

### Changed

- Improve documentation

## [0.6.0] - 2023-04-27

### Changed

- Enable strict TypeScript for improved type safety
- Update packages to address NPM security audit

### Fixed

- [#23](https://github.com/commitspark/graphql-api/issues/23) Data of unions with non-Entry members is
  not discernible after serialization

## [0.5.4] - 2023-03-15

### Changed

- Remove dependency injection package to support bundling with webpack & co.
- Upgrade to Apollo Server 4.5

## [0.5.3] - 2023-03-12

### Changed

- Improve GraphQL endpoint type definition

## [0.5.2] - 2022-11-14

### Changed

- Update dependencies
- Upgrade to Apollo Server 4

## [0.5.1] - 2022-11-04

### Changed

- Clean up unused dependencies
- Extensive update of README

### Fixed

- Fix omission of providing preceding commit hash when requesting a new commit from Git adapter

## [0.5.0] - 2022-11-01

### Changed

- Move NPM package to organization namespace
- Update to organization-based `git-adapter`

## [0.4.1] - 2022-10-25

### Changed

- Update to Git Adapter interface 0.4.0

## [0.4.0] - 2022-10-25

### Changed

- Move responsibility for Git adapter lifecycle out of library
- Make type query use commit hash for better performance

## [0.3.0] - 2022-10-24

### Changed

- Drop NestJS in favor of awilix due to https://github.com/nestjs/nest/issues/9622

## [0.2.1] - 2022-10-11

### Fixed

- Export signature of `ApiService`

### Changed

- Move example application into [separate repository](https://github.com/commitspark/example-code-serverless)

## [0.2.0] - 2022-10-07

### Changed

- Move GitLab (SaaS) implementation into [separate repository](https://github.com/commitspark/git-adapter-gitlab)
- Refactor code to be used as library
- Move application-specific code to example directory
- Upgrade to NestJS 9
- Refactor code to be truly stateless

## [0.1.0] - 2022-07-15

### Added

- Initial release
