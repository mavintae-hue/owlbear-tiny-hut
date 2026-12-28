import { vi } from "vitest";

vi.mock("@owlbear-rodeo/sdk", () => ({
  default: {
    isAvailable: false,
    isReady: false,
    onReady: vi.fn(),
    player: {
      getId: vi.fn(),
      getName: vi.fn(),
      getColor: vi.fn(),
      getRole: vi.fn(),
      getSelection: vi.fn(async () => []),
      select: vi.fn(),
    },
    room: {
      id: "test-room",
      getMetadata: vi.fn(async () => ({})),
      setMetadata: vi.fn(async () => {}),
      onMetadataChange: vi.fn(() => () => {}),
    },
    scene: {
      items: { getItems: vi.fn(async () => []), addItems: vi.fn(), deleteItems: vi.fn(), updateItems: vi.fn() },
      local: { getItems: vi.fn(async () => []), addItems: vi.fn(), deleteItems: vi.fn(), updateItems: vi.fn() },
      grid: { getDpi: vi.fn(async () => 150) },
    },
    broadcast: {
      sendMessage: vi.fn(async () => {}),
      onMessage: vi.fn(() => () => {}),
    },
    popover: { open: vi.fn(), close: vi.fn() },
    modal: { open: vi.fn(), close: vi.fn() },
  },
}));
