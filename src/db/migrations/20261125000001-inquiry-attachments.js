'use strict';

/**
 * Files attached to emails received into an inquiry. Kept apart from media_files on purpose:
 * media is public (website images), attachments are only served to signed-in staff.
 * data is NULL when the file was too large to import (skipped_reason says why); the row still
 * shows staff that the email had a file.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('inquiry_attachments', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true },
      inquiry_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'inquiries', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      message_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'inquiry_messages', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      filename: { type: Sequelize.STRING(255), allowNull: false },
      mime_type: { type: Sequelize.STRING(150), allowNull: false },
      size: { type: Sequelize.INTEGER, allowNull: false },
      data: { type: Sequelize.BLOB, allowNull: true },
      skipped_reason: { type: Sequelize.STRING(200), allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') },
    });
    await queryInterface.addIndex('inquiry_attachments', ['message_id']);
    await queryInterface.addIndex('inquiry_attachments', ['inquiry_id']);
  },
  async down(queryInterface) {
    await queryInterface.dropTable('inquiry_attachments');
  },
};
