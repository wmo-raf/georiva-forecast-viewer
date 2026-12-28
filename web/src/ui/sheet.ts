/**
 * The one choice a phone can have open: the layers, the models with
 * their runs, the overlays, or the settings. A desktop's overlays panel is
 * open by the same value. One value rather than a flag each, so opening one is closing
 * the others. Shared, because the map closes it too: a tap on the map while a
 * sheet is open closes the sheet and does nothing else.
 */
import { ref } from "vue";

export type SheetName = "layer" | "model" | "overlays" | "settings";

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
