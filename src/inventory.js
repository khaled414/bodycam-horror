/**
 * 6-Slot Stackable Bodycam Inventory
 * Slot 1 (idx 0): BATTERY    (spare cells, max 9)
 * Slot 2 (idx 1): EMP FLARE  (slow/stun canister, starts with 1, max 6)
 * Slot 3 (idx 2): BOTTLE     (heavy glass decoy, max 6)
 * Slot 4 (idx 3): FUSES      (0/3 - 3/3 generator fuses)
 * Slot 5 (idx 4): FUEL       (0/1 - 1/1 gasoline jerrycan for generator)
 * Slot 6 (idx 5): KEYS       (non-droppable keyring: GEN, STR)
 */

export const SLOT_DEFINITIONS = [
  { index: 0, keyNum: 1, id: 'battery', label: 'BATTERY', maxStack: 9, initial: 0 },
  { index: 1, keyNum: 2, id: 'emp_flare', label: 'EMP FLARE', maxStack: 6, initial: 1 },
  { index: 2, keyNum: 3, id: 'bottle', label: 'BOTTLE', maxStack: 6, initial: 0 },
  { index: 3, keyNum: 4, id: 'fuse', label: 'FUSES', maxStack: 3, initial: 0 },
  { index: 4, keyNum: 5, id: 'fuel', label: 'FUEL', maxStack: 1, initial: 0 },
  { index: 5, keyNum: 6, id: 'keys', label: 'KEYS', maxStack: 9, initial: 0 },
];

export function createInventory() {
  const counts = new Map();
  for (const def of SLOT_DEFINITIONS) {
    counts.set(def.id, def.initial);
  }

  const collectedKeyIds = new Set();
  const collectedKeyShorts = [];

  // Default to Slot 2 (EMP FLARE) so player starts ready to test throwables immediately
  let activeIndex = 1;
  const listeners = [];

  function notify() {
    const snap = getSnapshot();
    for (let i = 0; i < listeners.length; i++) {
      listeners[i](snap);
    }
  }

  function getDef(id) {
    return SLOT_DEFINITIONS.find((s) => s.id === id) || null;
  }

  function selectSlot(idx) {
    const wrapped = ((idx % SLOT_DEFINITIONS.length) + SLOT_DEFINITIONS.length) % SLOT_DEFINITIONS.length;
    if (wrapped === activeIndex) return false;
    activeIndex = wrapped;
    notify();
    return true;
  }

  function cycleSlot(delta) {
    return selectSlot(activeIndex + (delta > 0 ? 1 : -1));
  }

  function getActiveSlotIndex() {
    return activeIndex;
  }

  function getActiveSlot() {
    const def = SLOT_DEFINITIONS[activeIndex];
    return {
      ...def,
      count: def.id === 'keys' ? collectedKeyIds.size : counts.get(def.id) || 0,
    };
  }

  function getCount(id) {
    if (id === 'keys') return collectedKeyIds.size;
    return counts.get(id) || 0;
  }

  function addItem(id, amount = 1) {
    if (id === 'keys') return false;
    const def = getDef(id);
    if (!def) return false;
    const cur = counts.get(id) || 0;
    if (cur >= def.maxStack) return false;
    counts.set(id, Math.min(def.maxStack, cur + amount));
    notify();
    return true;
  }

  function consumeItem(id, amount = 1) {
    if (id === 'keys') return false; // Keys are never droppable or overwritable
    const cur = counts.get(id) || 0;
    if (cur < amount) return false;
    counts.set(id, cur - amount);
    notify();
    return true;
  }

  function addKey(keyId, shortLabel) {
    if (!keyId || collectedKeyIds.has(keyId)) return false;
    collectedKeyIds.add(keyId);
    collectedKeyShorts.push(shortLabel || keyId.toUpperCase());
    notify();
    return true;
  }

  function hasKey(keyId) {
    return collectedKeyIds.has(keyId);
  }

  function getKeys() {
    return Array.from(collectedKeyIds);
  }

  function getKeyShortNames() {
    return collectedKeyShorts;
  }

  function getSnapshot() {
    return {
      activeIndex,
      activeId: SLOT_DEFINITIONS[activeIndex].id,
      slots: SLOT_DEFINITIONS.map((def) => ({
        ...def,
        count: def.id === 'keys' ? collectedKeyIds.size : counts.get(def.id) || 0,
        badge:
          def.id === 'fuse'
            ? `${counts.get('fuse') || 0}/3`
            : def.id === 'fuel'
              ? `${counts.get('fuel') || 0}/1`
              : def.id === 'keys'
                ? collectedKeyShorts.length > 0
                  ? collectedKeyShorts.join(',')
                  : '0'
                : `x${counts.get(def.id) || 0}`,
      })),
      keys: Array.from(collectedKeyIds),
      keyShortNames: [...collectedKeyShorts],
    };
  }

  function reset() {
    for (const def of SLOT_DEFINITIONS) {
      counts.set(def.id, def.initial);
    }
    collectedKeyIds.clear();
    collectedKeyShorts.length = 0;
    activeIndex = 1;
    notify();
  }

  function onChange(fn) {
    listeners.push(fn);
    return () => {
      const i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  }

  return {
    slots: SLOT_DEFINITIONS,
    selectSlot,
    cycleSlot,
    getActiveSlotIndex,
    getActiveSlot,
    getCount,
    addItem,
    consumeItem,
    addKey,
    hasKey,
    getKeys,
    getKeyShortNames,
    getSnapshot,
    reset,
    onChange,
  };
}
