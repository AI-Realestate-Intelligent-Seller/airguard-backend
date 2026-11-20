const { Model } = require('sequelize');

/** A file attached to a proposal. Bytes stay in Postgres (private); `data` is excluded by default. */
module.exports = (sequelize, DataTypes) => {
  class ProposalFile extends Model {
    static associate(models) {
      ProposalFile.belongsTo(models.Proposal, { foreignKey: 'proposalId', as: 'proposal' });
      ProposalFile.belongsTo(models.Deal, { foreignKey: 'dealId', as: 'deal' });
    }
  }

  ProposalFile.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      dealId: { type: DataTypes.UUID, allowNull: false },
      proposalId: { type: DataTypes.UUID, allowNull: true },
      filename: { type: DataTypes.STRING(255), allowNull: false },
      mimeType: { type: DataTypes.STRING(150), allowNull: false },
      size: { type: DataTypes.INTEGER, allowNull: false },
      data: { type: DataTypes.BLOB, allowNull: false },
      position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      uploadedById: { type: DataTypes.UUID, allowNull: true },
    },
    {
      sequelize,
      modelName: 'ProposalFile',
      tableName: 'proposal_files',
      updatedAt: false,
      defaultScope: { attributes: { exclude: ['data'] } },
    }
  );

  ProposalFile.prototype.toJSON = function () {
    const { data, ...rest } = this.get(); // eslint-disable-line no-unused-vars
    return rest;
  };

  return ProposalFile;
};
