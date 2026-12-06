// Worker → external call edges, shared by the queue's drain bound and the workers stage.
export const W_CALLS = [
  ['workers-profileApi', 'profileApi'],
  ['workers-partnerGateway', 'partnerGateway'],
  ['workers-push', 'push'],
  ['workers-smsEmail', 'smsEmail'],
  ['workers-payments', 'payments'],
  ['workers-llm', 'llm'],
] as const;
