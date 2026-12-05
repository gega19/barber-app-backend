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
