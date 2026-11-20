'use strict';

/**
 * Articles — news, guides and blog posts for the public website.
 * Content is Markdown. A published article with a future published_at is "scheduled":
 * the website only lists articles whose published_at has passed.
 *
 * Built-in roles get the new permissions appended (existing grants are kept).
 */
const ROLE_GRANTS = {
  'operations-manager': ['articles:*'],
  'product-manager': ['articles:*'],
  marketing: ['articles:*'],
  'sales-manager': ['articles:read'],
  analyst: ['articles:read'],
};

const fk = (Sequelize, table) => ({
  type: Sequelize.UUID,
  allowNull: true,
  references: { model: table, key: 'id' },
  onUpdate: 'CASCADE',
  onDelete: 'SET NULL',
});

module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    const opts = { transaction: t };
    try {
      await queryInterface.createTable(
        'articles',
        {
          id: { type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true },
          slug: { type: Sequelize.STRING(160), allowNull: false, unique: true },
          title: { type: Sequelize.STRING(200), allowNull: false },
          excerpt: { type: Sequelize.STRING(500), allowNull: true },
          content: { type: Sequelize.TEXT, allowNull: true },
          cover_id: fk(Sequelize, 'media_files'),
          cover_alt: { type: Sequelize.STRING(200), allowNull: true },
          category: { type: Sequelize.STRING(40), allowNull: false, defaultValue: 'news' },
          tags: { type: Sequelize.ARRAY(Sequelize.STRING(40)), allowNull: false, defaultValue: [] },
          author_id: fk(Sequelize, 'users'),
          status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'draft' },
          featured: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
          published_at: { type: Sequelize.DATE, allowNull: true },
          seo_title: { type: Sequelize.STRING(70), allowNull: true },
          seo_description: { type: Sequelize.STRING(160), allowNull: true },
          word_count: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          reading_minutes: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          created_by_id: fk(Sequelize, 'users'),
          updated_by_id: fk(Sequelize, 'users'),
          created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') },
          updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('now') },
        },
        opts
      );
      await queryInterface.addIndex('articles', ['status', 'published_at'], opts);
      await queryInterface.addIndex('articles', ['category'], opts);
      await queryInterface.addIndex('articles', ['featured'], opts);
      await queryInterface.addIndex('articles', ['author_id'], opts);
      await queryInterface.sequelize.query('CREATE INDEX articles_tags_gin ON articles USING GIN (tags)', opts);

      for (const [slug, grants] of Object.entries(ROLE_GRANTS)) {
        await queryInterface.sequelize.query(
          `UPDATE roles
              SET permissions = permissions || ARRAY(SELECT unnest(CAST(:grants AS text[])) EXCEPT SELECT unnest(permissions)),
                  updated_at = now()
            WHERE slug = :slug`,
          { replacements: { slug, grants: `{${grants.join(',')}}` }, transaction: t }
        );
      }
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },

  async down(queryInterface) {
    const t = await queryInterface.sequelize.transaction();
    try {
      for (const [slug, grants] of Object.entries(ROLE_GRANTS)) {
        await queryInterface.sequelize.query(
          `UPDATE roles SET permissions = ARRAY(SELECT unnest(permissions) EXCEPT SELECT unnest(CAST(:grants AS text[]))) WHERE slug = :slug`,
          { replacements: { slug, grants: `{${grants.join(',')}}` }, transaction: t }
        );
      }
      await queryInterface.dropTable('articles', { transaction: t });
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },
};
