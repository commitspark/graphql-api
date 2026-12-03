import { Entry, EntryDraft } from '@commitspark/git-adapter'
import { GraphQLSchema, isObjectType } from 'graphql'
import { createError, ErrorCode } from '../graphql/errors.ts'
import { replaceEntryReferences } from '../graphql/schema-utils/entry-reference-util.ts'

interface RenameEntryDraftsInput {
  schema: GraphQLSchema
  /**
   * All entries of the commit to rename in, keyed by ID. They are not changed.
   */
  entries: ReadonlyMap<string, Entry>
  id: string
  newId: string
  /**
   * IDs of the entries referencing `id`, including `id` itself if the entry references itself.
   */
  referencingIds: string[]
  /**
   * IDs of the entries referencing `newId`.
   */
  newIdReferencingIds: string[]
}

/**
 * Returns the entry drafts that move entry `id` to `newId` and point all references to it to `newId`: the deletion of
 * the entry, the entry at its new ID, and the referencing entries. Throws `BAD_USER_INPUT` if `newId` is in use by an
 * entry, or if entries reference `newId` although no entry with this ID exists, as these references would otherwise
 * silently point to the renamed entry.
 */
export function createRenameEntryDrafts(
  input: RenameEntryDraftsInput,
): EntryDraft[] {
  const { schema, entries, id, newId, referencingIds, newIdReferencingIds } =
    input
  const details = { argumentName: 'newId', argumentValue: newId }
  if (entries.has(newId)) {
    throw createError(
      `An entry with id "${newId}" already exists.`,
      ErrorCode.BAD_USER_INPUT,
      details,
    )
  }
  if (newIdReferencingIds.length > 0) {
    const ids = newIdReferencingIds.map((refId) => `"${refId}"`)
    throw createError(
      `ID "${newId}" is referenced by entries [${ids.join(', ')}], although no entry with this ID exists.`,
      ErrorCode.BAD_USER_INPUT,
      details,
    )
  }

  const getEntry = (entryId: string): Entry => {
    const entry = entries.get(entryId)
    if (entry === undefined) {
      // not expected, as all IDs are determined from the same commit
      throw createError(
        `Entry "${entryId}" does not exist.`,
        ErrorCode.INTERNAL_ERROR,
        { fieldValue: entryId },
      )
    }
    return entry
  }
  const replaceReferences = (entry: Entry): Entry => {
    const entryType = schema.getType(entry.metadata.type)
    if (!isObjectType(entryType)) {
      // not expected, as referencing entries are determined with the same schema
      throw createError(
        `Entry "${entry.id}" is not of an object type.`,
        ErrorCode.INTERNAL_ERROR,
        { fieldValue: entry.id },
      )
    }
    return {
      ...entry,
      data: replaceEntryReferences(entryType, entry.data ?? null, id, newId),
    }
  }

  const entry = getEntry(id)
  // references of the entry to itself move with the entry
  const movedEntry = referencingIds.includes(id)
    ? replaceReferences(entry)
    : entry

  // drafts may share unchanged objects with `entries`, as neither are changed
  return [
    { ...entry, deletion: true },
    { ...movedEntry, id: newId, deletion: false },
    ...referencingIds
      .filter((referencingId) => referencingId !== id)
      .map((referencingId) => ({
        ...replaceReferences(getEntry(referencingId)),
        deletion: false,
      })),
  ]
}
