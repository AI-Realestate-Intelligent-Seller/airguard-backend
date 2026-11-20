'use strict';

/** The Email inbox is now fed by reading the mailbox over IMAP (the webhook was removed). */
const OLD = 'Emails sent to the shared inbox, received through the inbound email webhook.';
const NEW = 'Emails sent to the shared mailbox, read by the CRM over IMAP.';

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      'UPDATE inquiry_inboxes SET description = :next WHERE key = :key AND description = :prev',
      { replacements: { key: 'email', prev: OLD, next: NEW } }
    );
  },
  async down(queryInterface) {
    await queryInterface.sequelize.query(
      'UPDATE inquiry_inboxes SET description = :next WHERE key = :key AND description = :prev',
      { replacements: { key: 'email', prev: NEW, next: OLD } }
    );
  },
};
