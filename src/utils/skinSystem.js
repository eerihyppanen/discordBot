import { createJsonStore, dataFile } from './jsonStore.js';

export const emptyCollection = () => ({ totalLegendary: 0, skins: [], lastUnbox: 0 });
export const MAX_SKIN_NAME_LENGTH = 100;

export const validateSkinName = name => {
  if (name == null) return null;
  if (typeof name !== 'string' || !name.trim() || name.trim().length > MAX_SKIN_NAME_LENGTH) {
    throw new RangeError(`Skin names must contain 1–${MAX_SKIN_NAME_LENGTH} characters.`);
  }
  return name.trim();
};

export const createSkinSystem = (store) => ({
  initialize: store.initialize,
  flush: store.flush,
  read: store.read,
  get: store.readEntry,
  add: async (userId, name) => {
    const validated = validateSkinName(name);
    return store.updateEntry(userId, entry => {
      const userData = entry.value ??= emptyCollection();
      const skinName = validated || `Legendary Skin #${userData.totalLegendary + 1}`;
      const unboxedAt = Date.now();
      userData.totalLegendary += 1;
      userData.skins.push({ name: skinName, unboxedAt });
      userData.lastUnbox = unboxedAt;
      return { skinName, userData };
    });
  },
  undo: (userId) => store.updateEntry(userId, entry => {
    const userData = entry.value;
    if (!userData?.skins.length) return null;
    const skin = userData.skins.pop();
    userData.totalLegendary = Math.max(0, userData.totalLegendary - 1);
    userData.lastUnbox = userData.skins.at(-1)?.unboxedAt || 0;
    return { skin, userData };
  }),
});

export const skins = createSkinSystem(createJsonStore(dataFile('pubgSkins.json')));
