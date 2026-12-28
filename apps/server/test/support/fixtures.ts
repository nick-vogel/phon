/** The people and channels that several test files seed. A file that needs others keeps its own. */

/** The church's admin. */
export const ana = { personId: 'ana', name: 'Ana Ortiz', role: 'admin' as const }
export const ben = { personId: 'ben', name: 'Ben Okafor' }
export const cy = { personId: 'cy', name: 'Cy Park' }
export const dee = { personId: 'dee', name: 'Dee Mensah' }
export const eli = { personId: 'eli', name: 'Eli Brandt' }
/** A chat admin. */
export const fay = { personId: 'fay', name: 'Fay Okafor', role: 'chat-admin' as const }

export const announcements = {
  channelId: 'announcements',
  name: 'announcements',
  kind: 'announcements' as const,
}
export const general = { channelId: 'general', name: 'general', kind: 'open' as const }
/** A private channel that Ana and Fay are not in. */
export const staff = {
  channelId: 'staff',
  name: 'Staff',
  kind: 'private' as const,
  members: ['ben', 'cy', 'dee'],
}
