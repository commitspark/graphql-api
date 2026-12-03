import { migrate } from '../../../migration/migrate.ts'
import {
  assertExpectedVersion,
  findById,
} from '../../../persistence/persistence.ts'
import { getReferencingEntryIds } from '../../schema-utils/entry-reference-util.ts'
import { getCommitMessageOrDefault } from '../../../persistence/commit-message.ts'
import { assertValidNewEntryId } from '../../../validation/new-entry-id.ts'
import { createRenameEntryDrafts } from '../../../migration/rename-entry.ts'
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

    return {
      entries: createRenameEntryDrafts({
        schema: info.schema,
        entries: snapshot.entries,
        id,
        newId,
        referencingIds: await getReferencingEntryIds(context, info.schema, id),
        newIdReferencingIds: await getReferencingEntryIds(
          context,
          info.schema,
          newId,
        ),
      }),
      commit,
    }
  })

  return newId
}
