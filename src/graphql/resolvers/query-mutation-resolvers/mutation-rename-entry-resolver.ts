import { EntryDraft } from '@commitspark/git-adapter'
import { isObjectType } from 'graphql'
import { migrate } from '../../../migration/migrate.ts'
import {
  assertExpectedVersion,
  findById,
} from '../../../persistence/persistence.ts'
import { createError, ErrorCode } from '../../errors.ts'
import {
  getReferencingEntryIds,
  replaceEntryReferences,
} from '../../schema-utils/entry-reference-util.ts'
import { getCommitMessageOrDefault } from '../commit-message.ts'
import { assertValidNewEntryId } from '../new-entry-id.ts'
import { RenameEntryMutationResolver } from '../types.ts'

/**
 * Moves an entry to a new ID and points all references to it to the new ID, in a single commit. The changes to the
 * referencing entries are fully determined by the renamed entry, so the caller targets a single entry, while
 * multi-entry changes composed by the caller remain reserved to `migrate()`. The commit is created by `migrate()`, so
 * that it is validated like a migration: only errors caused by the rename block it, e.g. errors of the renamed entry,
 * but not unrelated existing errors of referencing entries.
 */
export const mutationRenameEntryResolver: RenameEntryMutationResolver = async (
  _source,
  args,
  context,
  info,
) => {
  const { id, newId } = args
  // an unchanged ID is not validated, as it is not a new ID
  if (newId !== id) {
    assertValidNewEntryId(newId, {
      argumentName: 'newId',
      argumentValue: newId,
    })
  }

  await migrate(context, async (snapshot) => {
    // throws NOT_FOUND for an unknown ID
    const storedEntry = await findById(context, id)
    await assertExpectedVersion(context, id, args.expectedVersion)
    const commit = getCommitMessageOrDefault(
      args.commit,
      `Rename ${storedEntry.metadata.type} "${id}" to "${newId}"`,
    )
    if (newId === id) {
      return { entries: [], commit }
    }
    if (snapshot.entries.has(newId)) {
      throw createError(
        `An entry with id "${newId}" already exists.`,
        ErrorCode.BAD_USER_INPUT,
        { argumentName: 'newId', argumentValue: newId },
      )
    }
    // existing references to the new ID must not silently point to the renamed entry
    const danglingReferenceIds = await getReferencingEntryIds(
      context,
      info.schema,
      newId,
    )
    if (danglingReferenceIds.length > 0) {
      const referencingIds = danglingReferenceIds
        .map((referencingId) => `"${referencingId}"`)
        .join(', ')
      throw createError(
        `ID "${newId}" is referenced by entries [${referencingIds}], although no entry with this ID exists.`,
        ErrorCode.BAD_USER_INPUT,
        { argumentName: 'newId', argumentValue: newId },
      )
    }

    // the snapshot holds copies of the stored entries, which can be changed
    const snapshotEntry = (entryId: string) => {
      const entry = snapshot.entries.get(entryId)
      if (entry === undefined) {
        // not expected, as all IDs are determined from the commit of the snapshot
        throw createError(
          `Entry "${entryId}" is missing in the snapshot.`,
          ErrorCode.INTERNAL_ERROR,
          { fieldValue: entryId },
        )
      }
      return entry
    }
    const replaceReferences = (referencingId: string): EntryDraft => {
      const entry = snapshotEntry(referencingId)
      const entryType = info.schema.getType(entry.metadata.type)
      if (!isObjectType(entryType)) {
        // not expected, as the reference index only contains entries of known types
        throw createError(
          `Entry "${referencingId}" is not of an object type.`,
          ErrorCode.INTERNAL_ERROR,
          { fieldValue: referencingId },
        )
      }
      return {
        ...entry,
        data: replaceEntryReferences(entryType, entry.data ?? null, id, newId),
        deletion: false,
      }
    }

    const referencingIds = await getReferencingEntryIds(
      context,
      info.schema,
      id,
    )
    // references of the entry to itself move with the entry
    const renamedEntry: EntryDraft = referencingIds.includes(id)
      ? { ...replaceReferences(id), id: newId }
      : { ...snapshotEntry(id), id: newId, deletion: false }

    return {
      entries: [
        { ...snapshotEntry(id), deletion: true },
        renamedEntry,
        ...referencingIds
          .filter((referencingId) => referencingId !== id)
          .map(replaceReferences),
      ],
      commit,
    }
  })

  return newId
}
