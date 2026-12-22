import {
  Bot, Building2, Gamepad2, Globe, Hash, MessageCircle, MessagesSquare, MessageSquareText,
  Plane, Send, Workflow, type LucideIcon,
} from "lucide-react";
import type { ChannelStatus, ImChannel } from "./contracts";
import { m2t } from "./language";


export const imPlatforms = {
  qq: { label: "QQ OneBot v11", tag: "OneBot", protocol: "NapCat / Lagrange", icon: MessagesSquare },
  qq_bot: { label: m2t("officialQQBot"), tag: "QQ Bot", protocol: "OpenAPI v2 (WS / Webhook)", icon: Bot },
  telegram: { label: "Telegram", tag: "Telegram", protocol: m2t("botAPILongPolling"), icon: Send },
  feishu: { label: m2t("feishuLark"), tag: m2t("feishu"), protocol: m2t("persistentConnectionsWebhooks"), icon: Plane },
  dingtalk: { label: m2t("dingtalk"), tag: m2t("dingtalk"), protocol: m2t("streamLongConnection"), icon: Workflow },
  discord: { label: "Discord", tag: "Discord", protocol: "Gateway v10", icon: Gamepad2 },
  wecom: { label: m2t("wecom"), tag: m2t("wecom"), protocol: m2t("encryptingWebhooksForCustomApplications"), icon: Building2 },
  slack: { label: "Slack", tag: "Slack", protocol: m2t("socketModePersistentConnection"), icon: Hash },
  matrix: { label: "Matrix", tag: "Matrix", protocol: m2t("clientServerV3LongPolling"), icon: Globe },
  whatsapp: { label: "WhatsApp", tag: "WhatsApp", protocol: "Cloud API Webhook", icon: MessageCircle },
  line: { label: "LINE", tag: "LINE", protocol: "Messaging API Webhook", icon: MessageSquareText },
} satisfies Record<ImChannel, { label: string; tag: string; protocol: string; icon: LucideIcon }>;

export const imChannels = Object.keys(imPlatforms) as ImChannel[];

export function isImChannel(channel: string): channel is ImChannel {
  return Object.hasOwn(imPlatforms, channel);
}

export function channelLabel(channel: string) {
  return isImChannel(channel) ? imPlatforms[channel].label : channel === "web" ? m2t("web") : channel;
}

export function channelState(status?: Pick<ChannelStatus, "enabled" | "connected">) {
  if (!status) return { id: "unknown", label: m2t("notReported"), tone: "neutral" } as const;
  if (!status.enabled) return { id: "disabled", label: m2t("disabled"), tone: "neutral" } as const;
  return status.connected ? { id: "connected", label: m2t("connected"), tone: "success" } as const
    : { id: "waiting", label: m2t("enabledButNotConnected"), tone: "warning" } as const;
}
