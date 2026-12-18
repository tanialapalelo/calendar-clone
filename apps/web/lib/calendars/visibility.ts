/**
 * Which calendars are shown, after the list of calendars was fetched.
 *
 * `known` is every calendar the user has already been shown. A calendar not in
 * it is new and starts visible; one that is in it keeps whatever the user chose.
 * An empty `visible` set therefore means the user hid everything, which is not
 * the same as "nothing loaded yet".
 */
export function reconcileVisibility(
  visible: ReadonlySet<string>,
  known: ReadonlySet<string>,
  ids: readonly string[],
): { visible: Set<string>; known: Set<string> } {
  const nextVisible = new Set<string>();
  for (const id of ids) {
    if (!known.has(id) || visible.has(id)) nextVisible.add(id);
  }
  return { visible: nextVisible, known: new Set(ids) };
}
