/**
 * The one sheet a phone can have open: the layers, the models, the runs or
 * the settings. One value rather than a flag each, so opening one is closing
 * the others. Shared, because the map closes it too: a tap on the map while a
 * sheet is open closes the sheet and does nothing else.
 */
import { ref } from "vue";

export type SheetName = "layer" | "model" | "run" | "settings";

const open = ref<SheetName | null>(null);

export function useSheet() {
  return {
    open,
    toggle(name: SheetName) {
      open.value = open.value === name ? null : name;
    },
    /** Close it; whether there was one to close. */
    close(): boolean {
      const was = open.value !== null;
      open.value = null;
      return was;
    },
  };
}
