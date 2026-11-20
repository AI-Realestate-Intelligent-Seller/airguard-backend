const { Model } = require('sequelize');
const { paginate } = require('./plugins');

/** A marketing lead (LEAD-0001): someone interested but not ready for sales yet. */
module.exports = (sequelize, DataTypes) => {
  class Lead extends Model {
    static associate(models) {
      Lead.belongsTo(models.Contact, { foreignKey: 'contactId', as: 'contact' });
      Lead.belongsTo(models.User, { foreignKey: 'ownerId', as: 'owner' });
      Lead.belongsTo(models.User, { foreignKey: 'createdById', as: 'createdBy' });
      Lead.belongsTo(models.Deal, { foreignKey: 'dealId', as: 'deal', constraints: false });
      Lead.hasMany(models.LeadContact, { foreignKey: 'leadId', as: 'people', onDelete: 'CASCADE' });
    }

    get reference() {
      return this.number ? `LEAD-${String(this.number).padStart(4, '0')}` : null;
    }
  }

  Lead.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      number: { type: DataTypes.INTEGER, autoIncrement: true },
      contactId: { type: DataTypes.UUID, allowNull: false },
      brand: { type: DataTypes.STRING(40), allowNull: true },
      interest: { type: DataTypes.STRING(200), allowNull: true },
      source: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'manual' },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'new' },
      ownerId: { type: DataTypes.UUID, allowNull: true },
      notes: { type: DataTypes.TEXT, allowNull: true },
      disqualifiedReason: { type: DataTypes.STRING(300), allowNull: true },
      lastContactedAt: { type: DataTypes.DATE, allowNull: true },
      convertedAt: { type: DataTypes.DATE, allowNull: true },
      dealId: { type: DataTypes.UUID, allowNull: true },
      createdById: { type: DataTypes.UUID, allowNull: true },
    },
    { sequelize, modelName: 'Lead', tableName: 'leads' }
  );

  paginate(Lead);

  Lead.prototype.toJSON = function () {
    const values = { ...this.get() };
    // every customer on the lead, main contact first
    if (values.people) {
      values.contacts = [...values.people].sort((a, b) => a.position - b.position).map((p) => (p.contact?.toJSON ? p.contact.toJSON() : p.contact)).filter(Boolean);
      delete values.people;
    }
    if (values.deal?.toJSON) {
      const d = values.deal.toJSON();
      values.deal = { id: d.id, reference: d.reference, stage: d.stage, title: d.title };
    }
    return { ...values, reference: this.reference };
  };

  return Lead;
};
