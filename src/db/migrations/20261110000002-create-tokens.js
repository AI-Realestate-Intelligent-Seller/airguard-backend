'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('tokens', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true },
      token: { type: Sequelize.TEXT, allowNull: false },
      user_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      type: { type: Sequelize.ENUM('refresh', 'resetPassword'), allowNull: false },
      expires: { type: Sequelize.DATE, allowNull: false },
      blacklisted: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') },
    });
    await queryInterface.addIndex('tokens', ['token', 'type']);
    await queryInterface.addIndex('tokens', ['user_id']);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('tokens');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_tokens_type";');
  },
};
