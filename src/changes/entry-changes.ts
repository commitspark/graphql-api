import { RequestContext } from '../client.ts'
import { callGitAdapter } from '../persistence/git-adapter-call.ts'
import { compareEntryIds } from '../persistence/entry-order.ts'

export enum EntryChangeKind {
  /**
   * The entry exists only at the newer commit.
   */
  ADDED = 'ADDED',
  /**
   * The entry exists at both commits with different content.
   */
  MODIFIED = 'MODIFIED',
  /**
   * The entry exists only at the older commit.
   */
  DELETED = 'DELETED',
}

export interface EntryChange {
  id: string
  kind: EntryChangeKind
  /**
   * Entry type at the newer commit; `null` if the entry was deleted.
   */
  type: string | null
  /**
   * Entry type at the older commit; `null` if the entry was added.
   */
  previousType: string | null
}

export interface EntryChangesResult {
  /**
   * Commit hash that `fromRef` resolved to.
   */
  from: string
  /**
   * Commit hash that `toRef` resolved to.
   */
  to: string
  /**
   * Changes of entries, ordered by entry ID.
   */
  changes: EntryChange[]
}

/**
 * Compares the entries of the commit `fromRef` resolves to with those of the current commit of the context. Only the
 * content of the two commits is compared, not the history between them.
 */
export async function getEntryChanges(
  context: RequestContext,
  fromRef: string,
): Promise<EntryChangesResult> {
  const from = await callGitAdapter(() =>
    context.gitAdapter.getLatestCommitHash(fromRef),
  )
  const to = context.getCurrentHash()
  // read one after the other, so that content shared by both commits is fetched only once
  const toRecord = await context.repositoryCache.getEntriesRecord(context, to)
  const fromRecord = await context.repositoryCache.getEntriesRecord(
    context,
    from,
  )

  const changes: EntryChange[] = []
  for (const [id, fromEntry] of fromRecord.byId) {
    const toEntry = toRecord.byId.get(id)
    if (toEntry === undefined) {
      changes.push({
        id,
        kind: EntryChangeKind.DELETED,
        type: null,
        previousType: fromEntry.metadata.type,
      })
    } else if (fromRecord.hashById.get(id) !== toRecord.hashById.get(id)) {
      changes.push({
        id,
        kind: EntryChangeKind.MODIFIED,
        type: toEntry.metadata.type,
        previousType: fromEntry.metadata.type,
      })
    }
  }
  for (const [id, toEntry] of toRecord.byId) {
    if (!fromRecord.byId.has(id)) {
      changes.push({
        id,
        kind: EntryChangeKind.ADDED,
        type: toEntry.metadata.type,
        previousType: null,
      })
    }
  }

  return {
    from,
    to,
    changes: changes.sort((a, b) => compareEntryIds(a.id, b.id)),
  }
}
