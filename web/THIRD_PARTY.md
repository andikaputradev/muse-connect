# Web UI sources

Muse Connect vendors the public [beUI registry](https://beui.dev/r/registry.json) through the `@beui` namespace in [components.json](./components.json). The copied components and their transitive helpers live in `src/components/agents/`, `src/components/motion/` and `src/lib/`. They build locally; the browser does not fetch component source from the registry.

| Surface | Registry component |
| --- | --- |
| Conversation list and timeline | `ai-sidebar`, `message-bubble` |
| Composer and reply progress | `prompt-input`, `thinking-shimmer` |
| Decisions and live logs | `approval-card`, `agent-activity` |
| Feedback and controls | `animated-toast-stack`, `animated-badge`, `button-base`, `tabs`, `bouncy-accordion` |

The Muse Connect integrations add selection-only mode to AI Sidebar, attachment-only submission to Prompt Input, and server-defined actions, metadata and an expired state to Approval Card. When refreshing any of these components, preserve these integration points and the matching app usage. The beUI theme uses the semantic color variables in `src/index.css`.

The mobile drawers use [shadcn/ui Sheet](https://ui.shadcn.com/docs/components/sheet), with the local `cn` alias and a localized close label. beUI, shadcn/ui, Inter, and JetBrains Mono license notices are served from [public/licenses/](./public/licenses/).

The light and dark semantic tokens, including the eight accent themes (oranye, terakota, teal, biru, hijau, ungu, merah, kuning) with light, dark, and system modes, are defined in `src/styles/themes.css`. Gradients are used for the page backdrop, section separators, the primary call to action, heading accents, and a few accent washes.

The console's layout language (framed page, glass navigation pill, two-tone page headings, dark status card, numbered readiness cards, and large footer) follows the design of the owner's own andikadev.com site.

The embedded Compose login window loads [noVNC 1.7.0](https://github.com/novnc/noVNC/tree/v1.7.0) on demand. Its unmodified source is available at the linked tag under MPL 2.0. See [license notices](./public/licenses/novnc.txt).
