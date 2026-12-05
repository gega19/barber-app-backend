import {
  Feature,
  Policy,
  catalog,
  decision,
  features,
} from './pilot-policy';

const channelFeatures: Feature[] = ['bookings', 'reminders'];
export type Choices = Record<Feature, boolean>;
export type Channel = {
  connectorId: string | null;
  name: string | null;
  preview: boolean;
};

export function emptyChoices(): Choices {
  return { bookings: false, payments: false, reminders: false, summaries: false };
}

export function choicesOf(row: {
  bookings: boolean;
  payments: boolean;
  reminders: boolean;
  summaries: boolean;
} | null): Choices {
  return row
    ? { bookings: row.bookings, payments: row.payments, reminders: row.reminders, summaries: row.summaries }
    : emptyChoices();
}

export function channelOf(row: {
  whatsappConnectorId: string | null;
  whatsappName: string | null;
  whatsappPreview: boolean;
} | null): Channel {
  return {
    connectorId: row?.whatsappConnectorId ?? null,
    name: row?.whatsappName ?? null,
    preview: row?.whatsappPreview ?? false,
  };
}

export function externalRef(barberId: string) {
  return `bartop:${barberId}`;
}

export function barberIdFromRef(ref: string) {
  return ref.startsWith('bartop:') ? ref.slice('bartop:'.length) : null;
}

export function nextChoices(
  policy: Policy,
  barberId: string,
  current: Choices,
  feature: Feature,
  enabled: boolean,
): { ok: true; choices: Choices } | { ok: false } {
  if (enabled && !decision(policy, feature, barberId).allowed) return { ok: false };
  return { ok: true, choices: { ...current, [feature]: enabled } };
}

export function activationView(
  policy: Policy,
  barberId: string,
  choices: Choices,
  channel: Channel,
  supportEmail: string,
) {
  const items = features.map((key) => {
    const access = decision(policy, key, barberId);
    const needsChannel = channelFeatures.includes(key);
    const chosen = access.allowed && choices[key];
    const active = chosen && (!needsChannel || Boolean(channel.connectorId));
    const message = `Quiero probar ${catalog[key]}. Mi cuenta de barbero es ${barberId}`;
    const support =
      !access.allowed && !policy.rules[key].paused && supportEmail
        ? `mailto:${supportEmail}?subject=${encodeURIComponent(message)}`
        : null;
    return {
      key,
      label: catalog[key],
      ...access,
      needsChannel,
      chosen,
      active,
      support,
    };
  });
  return {
    features: items,
    channel: {
      required: items.some((item) => item.chosen && item.needsChannel),
      connected: Boolean(channel.connectorId),
      name: channel.name,
      preview: channel.preview,
    },
  };
}
