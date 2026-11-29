function enrollOffer(accountToken, offerId) {
    return withRequestSlot(observe => sendEnrollmentRequest(accountToken, offerId, observe)).then(answer => answer.status);
}

// Resolves with { status, code, httpStatus } for every explicit answer: any HTTP
// 200 body, or an HTTP 400 refusal body. Every other failure rejects.
async function sendEnrollmentRequest(accountToken, offerId, observe) {
    let response;
    let httpStatus = 200;
    try {
        response = await sendJsonRequest(`${SETTINGS.functionsBase}/${CARD_ENROLLMENT_ENDPOINT}`, {
            accountToken,
            body: cardEnrollmentBody(accountToken, offerId), observe,
            validateResponse: payload => cardEnrollmentStatus(payload, accountToken, offerId) === 'ENROLLED'
        });
    } catch (error) {
        response = cardEnrollmentRefusalWithHttp400(error, accountToken, offerId);
        if (!response) throw error;
        httpStatus = 400;
        observe('failure');
    }
    const status = cardEnrollmentStatus(response, accountToken, offerId);
    const cardName = state.accounts.find((account) => account.token === accountToken)?.cardName || 'Selected card';
    log(`${cardName}: ${status} (${httpStatus === 400 ? 'HTTP 400, ' : ''}${cardEnrollmentEvidence(response)}).`);
    return { status, code: cardEnrollmentExplanationCode(response), httpStatus };
}
