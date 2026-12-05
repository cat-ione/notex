// The nightly site (/notex/nightly/) is on the same origin as the release (/notex/), so the
// browser would give both the same storage: a nightly with a change to how notes are kept could
// harm the release's note. The nightly keeps its own: every localStorage key and IndexedDB
// database under a name of its own. (Run before the app's first module reads anything.)
import { CHANNEL } from '$lib/channel';

if (CHANNEL === 'nightly' && typeof window !== 'undefined') {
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
