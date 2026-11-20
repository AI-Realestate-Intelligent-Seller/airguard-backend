'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Imports the three Orrington Publishing titles already shown on the marketing site
 * (frontend/src/data/books.ts) as published books, with their covers.
 * Runs only when the books table is empty, so CRM edits are never overwritten.
 */
const COVERS_DIR = path.resolve(__dirname, '../../../../frontend/public/images/site/books');

const BOOKS = [
  {
    slug: '30-dias',
    title: '30 Días',
    shortTitle: '30 Días',
    subtitle: 'Garantiza que mejorarás',
    cover: '30-dias.webp',
    spine: '#2d4a63',
    language: 'Spanish',
  },
  {
    slug: 'liquid-assets',
    title: 'Liquid Assets',
    shortTitle: 'Liquid Assets',
    subtitle: 'How to make money by drinking water',
    cover: 'liquid-assets.webp',
    spine: '#2b6a86',
    language: 'English',
  },
  {
    slug: 'king-hydrogen',
    title: 'The Great King: King Hydrogen',
    shortTitle: 'The Great King',
    subtitle: 'Special Edition',
    cover: 'king-hydrogen-book.webp',
    spine: '#121a2e',
    language: 'English',
  },
];

module.exports = {
  async up(queryInterface) {
    const [[{ count }]] = await queryInterface.sequelize.query('SELECT COUNT(*)::int AS count FROM books');
    if (count > 0) return;

    const now = new Date();
    for (const [index, book] of BOOKS.entries()) {
      const file = path.join(COVERS_DIR, book.cover);
      let coverId = null;
      if (fs.existsSync(file)) {
        const data = fs.readFileSync(file);
        const [[media]] = await queryInterface.sequelize.query(
          `INSERT INTO media_files (filename, mime_type, size, data, created_at)
           VALUES (:filename, 'image/webp', :size, :data, now()) RETURNING id`,
          { replacements: { filename: book.cover, size: data.length, data } }
        );
        coverId = media.id;
      }
      await queryInterface.bulkInsert('books', [
        {
          slug: book.slug,
          title: book.title,
          short_title: book.shortTitle,
          subtitle: book.subtitle,
          author: 'Dr. James Orrington',
          language: book.language,
          cover_id: coverId,
          spine_color: book.spine,
          status: coverId ? 'published' : 'draft',
          published_at: coverId ? now : null,
          sort_order: index,
          currency: 'USD',
          featured: index === 2,
          created_at: now,
          updated_at: now,
        },
      ]);
    }
  },

  async down(queryInterface) {
    const [rows] = await queryInterface.sequelize.query('SELECT cover_id FROM books WHERE slug IN (:slugs)', {
      replacements: { slugs: BOOKS.map((b) => b.slug) },
    });
    await queryInterface.bulkDelete('books', { slug: BOOKS.map((b) => b.slug) });
    const ids = rows.map((r) => r.cover_id).filter(Boolean);
    if (ids.length) await queryInterface.bulkDelete('media_files', { id: ids });
  },
};
