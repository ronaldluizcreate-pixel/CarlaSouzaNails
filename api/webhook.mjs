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
    const paymentId = String(payment.id || '').trim();
    const paymentStatus = String(payment.status || '').trim().toUpperCase();
    const paymentValue = Number(payment.value || 0);

    // 1. Exige apenas que exista um ID de pagamento (aceitando IDs reais no formato pay_0_...)
    if (!paymentId) {
      return res.status(200).json({ ignored: true, reason: 'missing_payment_id' });
    }

    // 2. Exige evento de pagamento confirmado/recebido E status interno CONFIRMED/RECEIVED
    const isPaidEvent = event === 'PAYMENT_CONFIRMED' || event === 'PAYMENT_RECEIVED';
    const isPaidStatus = paymentStatus === 'CONFIRMED' || paymentStatus === 'RECEIVED';

    if (!isPaidEvent || !isPaidStatus || paymentValue <= 0) {
      return res.status(200).json({
        ignored: true,
        event,
        status: paymentStatus,
        value: paymentValue
      });
    }

    const FIREBASE_DB_URL = 'https://carlasouza-nails-default-rtdb.firebaseio.com';
    const subUrl = `${FIREBASE_DB_URL}/assinatura.json`;

    const currentResp = await fetch(subUrl);
    if (!currentResp.ok) {
      const errText = await currentResp.text();
      return res.status(502).json({ error: 'Erro ao ler Firebase', details: errText });
    }
    const currentData = (await currentResp.json()) || {};

    // 3. Evita processar o mesmo pagamento duas vezes
    if (currentData.ultimoPaymentId === paymentId) {
      return res.status(200).json({ ok: true, duplicate: true, paymentId });
    }

    const now = new Date();
    const todayIso = now.toISOString().split('T')[0];

    // Soma 30 dias em cima do vencimento atual se ainda não venceu; caso contrário, 30 dias a partir de hoje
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
      ultimoValorPago: paymentValue,
      ultimoPaymentId: paymentId,
      formaPagamento: payment.billingType || 'PIX',
      linkPagamento: 'https://www.asaas.com/000/c/t7118odrh243x44q'
    };

    const putResp = await fetch(subUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updatedSubscription)
    });

    if (!putResp.ok) {
      const errText = await putResp.text();
      return res.status(502).json({ error: 'Erro ao gravar no Firebase', details: errText });
    }

    return res.status(200).json({
      ok: true,
      proximoVencimento: nextDueIso,
      paymentId
    });
  } catch (err) {
    console.error('Erro webhook Asaas:', err);
    return res.status(500).json({ error: 'Erro interno no webhook' });
  }
}
