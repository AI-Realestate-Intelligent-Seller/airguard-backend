const { Model } = require('sequelize');

/** A proposal emailed to a deal's customers (PROP-0001), now or at `scheduledAt`. */
module.exports = (sequelize, DataTypes) => {
  class Proposal extends Model {
    static associate(models) {
      Proposal.belongsTo(models.Deal, { foreignKey: 'dealId', as: 'deal' });
      Proposal.belongsTo(models.User, { foreignKey: 'senderId', as: 'sender' });
      Proposal.belongsTo(models.User, { foreignKey: 'createdById', as: 'createdBy' });
      Proposal.hasMany(models.ProposalFile, { foreignKey: 'proposalId', as: 'files' });
    }

    get reference() {
      return this.number ? `PROP-${String(this.number).padStart(4, '0')}` : null;
    }
  }

  Proposal.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      number: { type: DataTypes.INTEGER, autoIncrement: true },
      dealId: { type: DataTypes.UUID, allowNull: false },
      subject: { type: DataTypes.STRING(200), allowNull: false },
      message: { type: DataTypes.TEXT, allowNull: false },
      recipientIds: { type: DataTypes.ARRAY(DataTypes.UUID), allowNull: false, defaultValue: [] },
      cc: { type: DataTypes.ARRAY(DataTypes.TEXT), allowNull: false, defaultValue: [] },
      includeProducts: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'draft' },
      scheduledAt: { type: DataTypes.DATE, allowNull: true },
      sentAt: { type: DataTypes.DATE, allowNull: true },
      sentTo: { type: DataTypes.ARRAY(DataTypes.TEXT), allowNull: true },
      error: { type: DataTypes.STRING(500), allowNull: true },
      senderId: { type: DataTypes.UUID, allowNull: true },
      createdById: { type: DataTypes.UUID, allowNull: true },
    },
    { sequelize, modelName: 'Proposal', tableName: 'proposals' }
  );

  Proposal.prototype.toJSON = function () {
    const values = { ...this.get() };
    if (values.files) values.files = [...values.files].sort((a, b) => a.position - b.position).map((f) => (f.toJSON ? f.toJSON() : f));
    return { ...values, reference: this.reference };
  };

  return Proposal;
};
