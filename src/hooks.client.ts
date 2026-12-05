// Before the app starts (SvelteKit waits for `init`, and nothing of the app's is loaded yet):
//
// - a reset asked for (see reset.ts) clears what notex keeps;
// - the nightly site (/notex/nightly/) keeps its own storage. It's on the same origin as the
//   release (/notex/), so the browser would give both the same storage, and a nightly with a
//   change to how notes are kept could harm the release's note: every localStorage key and
//   IndexedDB database of the nightly's is under a name of its own.
import type { ClientInit } from '@sveltejs/kit';
import { CHANNEL } from '$lib/channel';
import { resetIfAsked } from '$lib/reset';

export const init: ClientInit = async () => {
  await resetIfAsked();
  if (CHANNEL === 'nightly') ownStorage();
};

function ownStorage() {
  const own = (k: string) => `nightly:${k}`;
  const S = Storage.prototype;
  const { getItem, setItem, removeItem } = S;
  S.getItem = function (this: Storage, k: string) {
    return getItem.call(this, own(k));
  };
  S.setItem = function (this: Storage, k: string, v: string) {
    setItem.call(this, own(k), v);
  };
  S.removeItem = function (this: Storage, k: string) {
    removeItem.call(this, own(k));
  };
  const D = IDBFactory.prototype;
  const { open, deleteDatabase } = D;
  D.open = function (this: IDBFactory, name: string, version?: number) {
    return version === undefined ? open.call(this, own(name)) : open.call(this, own(name), version);
  };
  D.deleteDatabase = function (this: IDBFactory, name: string) {
    return deleteDatabase.call(this, own(name));
  };
}
