const { Model } = require('sequelize');
const { paginate } = require('./plugins');
const { dealStages, OPEN_DEAL_STAGES } = require('../config/enums');

/** A sales opportunity (DEAL-0001): who, which brand, how far along, how much, who owns it, what's next. */
module.exports = (sequelize, DataTypes) => {
  class Deal extends Model {
    static associate(models) {
      Deal.belongsTo(models.Contact, { foreignKey: 'contactId', as: 'contact' });
      Deal.belongsTo(models.User, { foreignKey: 'ownerId', as: 'owner' });
      Deal.belongsTo(models.User, { foreignKey: 'createdById', as: 'createdBy' });
      Deal.belongsTo(models.Inquiry, { foreignKey: 'inquiryId', as: 'inquiry' });
      Deal.belongsTo(models.Booking, { foreignKey: 'bookingId', as: 'booking' });
      Deal.belongsTo(models.Order, { foreignKey: 'orderId', as: 'order' });
      Deal.belongsTo(models.Lead, { foreignKey: 'leadId', as: 'lead' });
      Deal.hasMany(models.DealItem, { foreignKey: 'dealId', as: 'items', onDelete: 'CASCADE' });
      Deal.hasMany(models.Proposal, { foreignKey: 'dealId', as: 'proposals', onDelete: 'CASCADE' });
      Deal.hasMany(models.DealContact, { foreignKey: 'dealId', as: 'people', onDelete: 'CASCADE' });
    }

    get reference() {
      return this.number ? `DEAL-${String(this.number).padStart(4, '0')}` : null;
    }

    get isOpen() {
      return OPEN_DEAL_STAGES.includes(this.stage);
    }
  }

  Deal.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      number: { type: DataTypes.INTEGER, autoIncrement: true },
      title: { type: DataTypes.STRING(200), allowNull: false },
      contactId: { type: DataTypes.UUID, allowNull: false },
      brand: { type: DataTypes.STRING(40), allowNull: true },
      stage: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'new' },
      value: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: 'USD' },
      expectedCloseDate: { type: DataTypes.DATEONLY, allowNull: true },
      source: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'manual' },
      ownerId: { type: DataTypes.UUID, allowNull: true },
      assignedAt: { type: DataTypes.DATE, allowNull: true },
      nextStep: { type: DataTypes.STRING(200), allowNull: true },
      nextStepAt: { type: DataTypes.DATE, allowNull: true },
      lostReason: { type: DataTypes.STRING(30), allowNull: true },
      lostNote: { type: DataTypes.STRING(500), allowNull: true },
      wonOnline: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      stageChangedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      closedAt: { type: DataTypes.DATE, allowNull: true },
      notes: { type: DataTypes.TEXT, allowNull: true },
      inquiryId: { type: DataTypes.UUID, allowNull: true },
      bookingId: { type: DataTypes.UUID, allowNull: true },
      orderId: { type: DataTypes.UUID, allowNull: true },
      leadId: { type: DataTypes.UUID, allowNull: true },
      createdById: { type: DataTypes.UUID, allowNull: true },
    },
    { sequelize, modelName: 'Deal', tableName: 'deals' }
  );

  paginate(Deal);

  Deal.prototype.toJSON = function () {
    const values = { ...this.get() };
    values.value = Number(values.value || 0);
    // every customer on the deal, main contact first
    if (values.people) {
      values.contacts = [...values.people].sort((a, b) => a.position - b.position).map((p) => (p.contact?.toJSON ? p.contact.toJSON() : p.contact)).filter(Boolean);
      delete values.people;
    }
    if (values.items) values.items = [...values.items].sort((a, b) => a.position - b.position).map((i) => (i.toJSON ? i.toJSON() : i));
    ['inquiry', 'booking', 'order', 'lead'].forEach((k) => {
      if (values[k]?.toJSON) {
        const linked = values[k].toJSON();
        values[k] = { id: linked.id, reference: linked.reference, status: linked.status, ...(linked.subject && { subject: linked.subject }), ...(linked.inbox && { inbox: { key: linked.inbox.key, name: linked.inbox.name } }), ...(linked.total != null && { total: linked.total, currency: linked.currency }), ...(linked.scheduledAt !== undefined && { scheduledAt: linked.scheduledAt }) };
      }
    });
    const probability = dealStages.find((s) => s.value === values.stage)?.probability ?? 0;
    return {
      ...values,
      reference: this.reference,
      isOpen: this.isOpen,
      probability,
      overdue: this.isOpen && !!values.nextStepAt && new Date(values.nextStepAt) < new Date(),
    };
  };

  return Deal;
};
