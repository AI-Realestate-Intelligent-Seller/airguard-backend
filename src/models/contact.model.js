const { Model } = require('sequelize');
const { paginate } = require('./plugins');

module.exports = (sequelize, DataTypes) => {
  class Contact extends Model {
    static associate(models) {
      Contact.belongsTo(models.Organization, { foreignKey: 'organizationId', as: 'organization' });
      Contact.belongsTo(models.User, { foreignKey: 'createdById', as: 'createdBy' });
      Contact.hasMany(models.Booking, { foreignKey: 'contactId', as: 'bookings' });
      Contact.hasMany(models.SupportTicket, { foreignKey: 'contactId', as: 'tickets' });
    }
  }

  Contact.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      firstName: { type: DataTypes.STRING(100), allowNull: false },
      lastName: { type: DataTypes.STRING(100), allowNull: true },
      email: {
        type: DataTypes.STRING(255),
        allowNull: true,
        unique: true,
        set(value) {
          this.setDataValue('email', value ? value.trim().toLowerCase() : null);
        },
      },
      phone: { type: DataTypes.STRING(30), allowNull: true },
      jobTitle: { type: DataTypes.STRING(100), allowNull: true },
      organizationId: { type: DataTypes.UUID, allowNull: true },
      source: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'manual' },
      notes: { type: DataTypes.TEXT, allowNull: true },
      createdById: { type: DataTypes.UUID, allowNull: true },
      fullName: {
        type: DataTypes.VIRTUAL,
        get() {
          return [this.firstName, this.lastName].filter(Boolean).join(' ');
        },
      },
    },
    { sequelize, modelName: 'Contact', tableName: 'contacts' }
  );

  paginate(Contact);
  return Contact;
};
