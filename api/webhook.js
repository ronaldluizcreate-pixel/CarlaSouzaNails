export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const expectedToken = process.env.ASAAS_WEBHOOK_TOKEN;
    const receivedToken = req.headers['asaas-access-token'];
    if (expectedToken && receivedToken !== expectedToken) {
      return res.status(401).json({ error: 'Token inválido' });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const event = body.event;
    const payment = body.payment || {};

    // Só libera/renova quando o pagamento é confirmado ou recebido
    if (event !== 'PAYMENT_CONFIRMED' && event !== 'PAYMENT_RECEIVED') {
      return res.status(200).json({ ignored: true, event });
    }

    const FIREBASE_DB_URL = 'https://carlasouza-nails-default-rtdb.firebaseio.com';
    const subUrl = `${FIREBASE_DB_URL}/assinatura.json`;

    // Lê o estado atual da assinatura
    const currentResp = await fetch(subUrl);
    const currentData = (await currentResp.json()) || {};

    // Evita processar o mesmo payment.id duas vezes
    if (payment.id && currentData.ultimoPaymentId === payment.id) {
      return res.status(200).json({ ok: true, duplicate: true });
    }

    const now = new Date();
    const todayIso = now.toISOString().split('T')[0];

    // Se ainda não venceu, soma 30 dias em cima do vencimento atual; se já venceu, soma 30 dias a partir de hoje
    let baseDate = new Date(`${todayIso}T12:00:00Z`);
    if (currentData.proximoVencimento && currentData.proximoVencimento > todayIso) {
      baseDate = new Date(`${currentData.proximoVencimento}T12:00:00Z`);
    }
    baseDate.setUTCDate(baseDate.getUTCDate() + 30);
    const nextDueIso = baseDate.toISOString().split('T')[0];

    const updatedSubscription = {
      ...currentData,
      status: 'em_dia',
      proximoVencimento: nextDueIso,
      ultimoPagamentoEm: now.toISOString(),
      ultimoValorPago: Number(payment.value || currentData.valorMensal || 0),
      ultimoPaymentId: payment.id || '',
      formaPagamento: payment.billingType || 'PIX',
      linkPagamento: payment.invoiceUrl || currentData.linkPagamento || ''
    };

    await fetch(subUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updatedSubscription)
    });

    return res.status(200).json({
      ok: true,
      proximoVencimento: nextDueIso,
      paymentId: payment.id || null
    });
  } catch (err) {
    console.error('Erro webhook Asaas:', err);
    return res.status(500).json({ error: 'Erro interno no webhook' });
  }
}