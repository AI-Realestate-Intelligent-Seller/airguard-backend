'use strict';

/** Profile pictures: users.avatar_id → media_files (image bytes live there). */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('users', 'avatar_id', {
      type: Sequelize.UUID,
      allowNull: true,
      references: { model: 'media_files', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('users', 'avatar_id');
  },
};
