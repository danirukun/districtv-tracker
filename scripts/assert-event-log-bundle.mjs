// A Worker upload replaces the live script. Refuse a bundle that would drop /api/events.
export function assertEventLogBundle(source) {
  const missing = ['"/api/events"', 'eventsApi', 'applyRankOverrides'].filter(needle => !source.includes(needle))
  if (missing.length) throw new Error('refuse deploy: worker bundle is missing ' + missing.join(', '))
}
