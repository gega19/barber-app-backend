import { config } from '../config/env';

type Connector = { id?: string; name?: string; external_ref?: string };

export async function startWhatsapp(externalRef: string, returnUrl: string) {
  const response = await fetch(`${config.pulbot.baseUrl}/api/v1/connection-links/authorize/`, {
    method: 'POST',
    headers: {
      'X-API-Key': config.pulbot.apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      provider: 'whatsapp',
      external_ref: externalRef,
      connector_name: 'WhatsApp de atención',
      return_url: returnUrl,
    }),
  });
  if (!response.ok) {
    throw new Error('Pulbot no pudo iniciar la conexión de WhatsApp');
  }
  const body = (await response.json()) as { data?: { authorize_url?: string } };
  if (!body.data?.authorize_url) throw new Error('Pulbot no devolvió el enlace de WhatsApp');
  return body.data.authorize_url;
}

export async function confirmWhatsapp(externalRef: string, connectorId: string) {
  const url = new URL(`${config.pulbot.baseUrl}/api/v1/resource-connectors/`);
  url.searchParams.set('external_ref', externalRef);
  url.searchParams.set('platform', 'whatsapp');
  url.searchParams.set('count', '20');
  const response = await fetch(url, { headers: { 'X-API-Key': config.pulbot.apiKey } });
  if (!response.ok) throw new Error('Pulbot no confirmó el WhatsApp');
  const body = (await response.json()) as { data?: Connector[] | { results?: Connector[] } };
  const rows = Array.isArray(body.data) ? body.data : body.data?.results ?? [];
  const match = rows.find((row) => row.id === connectorId && row.external_ref === externalRef);
  if (!match?.id) return null;
  return { id: match.id, name: match.name || 'WhatsApp de atención' };
}

/**
 * Adds the barber's WhatsApp to the booking flow's shared trigger.
 *
 * Every barber uses the same flow: Pulbot passes it the `external_ref` of the
 * WhatsApp that received the message and replies through that WhatsApp.
 * `assign-channel` does not fit: it replaces the trigger's channel (each new
 * barber pushed out the previous one) and requires the flow to be off.
 */
export async function activateBookingFlow(connectorId: string) {
  await setBookingChannel(connectorId, true);
}

/** Removes one WhatsApp from the shared trigger; other barbers stay active. */
export async function deactivateBookingFlow(connectorId: string) {
  await setBookingChannel(connectorId, false);
}

async function setBookingChannel(connectorId: string, enabled: boolean) {
  const triggerStateId = config.pulbot.bookingTriggerStateId;
  if (!config.pulbot.apiKey || !triggerStateId) return;
  const response = await fetch(
    `${config.pulbot.baseUrl}/api/v1/flows/states/${triggerStateId}/production-mode/`,
    {
      method: 'PATCH',
      headers: {
        'X-API-Key': config.pulbot.apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ enabled, connector_id: connectorId }),
    },
  );
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 300);
    const action = enabled ? 'activó' : 'desactivó';
    throw new Error(`Pulbot no ${action} las reservas para este WhatsApp (${response.status}): ${detail}`);
  }
}
