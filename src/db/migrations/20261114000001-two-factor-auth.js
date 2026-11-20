'use strict';

/**
 * Two-factor authentication.
 * users: authenticator (TOTP) secret — AES-256-GCM encrypted — and per-method switches.
 * verification_codes: one-time email codes (only a SHA-256 hash is stored).
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    const opts = { transaction: t };
    try {
      await queryInterface.addColumn('users', 'totp_secret', { type: Sequelize.TEXT, allowNull: true }, opts);
      await queryInterface.addColumn('users', 'totp_pending_secret', { type: Sequelize.TEXT, allowNull: true }, opts);
      await queryInterface.addColumn(
        'users',
        'totp_enabled',
        { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
        opts
      );
      await queryInterface.addColumn('users', 'totp_last_step', { type: Sequelize.BIGINT, allowNull: true }, opts);
      await queryInterface.addColumn(
        'users',
        'email_two_factor_enabled',
        { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
        opts
      );

      await queryInterface.createTable(
        'verification_codes',
        {
          id: { type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true },
          user_id: {
            type: Sequelize.UUID,
            allowNull: false,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'CASCADE',
          },
          purpose: { type: Sequelize.STRING(30), allowNull: false },
          code_hash: { type: Sequelize.STRING(64), allowNull: false },
          attempts: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          expires_at: { type: Sequelize.DATE, allowNull: false },
          consumed_at: { type: Sequelize.DATE, allowNull: true },
          created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') },
        },
        opts
      );
      await queryInterface.addIndex('verification_codes', ['user_id', 'purpose', 'created_at'], opts);
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },

  async down(queryInterface) {
    await queryInterface.dropTable('verification_codes');
    for (const col of ['email_two_factor_enabled', 'totp_last_step', 'totp_enabled', 'totp_pending_secret', 'totp_secret']) {
      await queryInterface.removeColumn('users', col);
    }
  },
};
