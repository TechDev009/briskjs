import { createRoot } from "react-dom/client";

export function mount(View, container, onError) {
  createRoot(container, { onUncaughtError: onError }).render(<View />);
}
