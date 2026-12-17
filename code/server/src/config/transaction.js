import mongoose from 'mongoose';

export async function withTransactionIfSupported(operation) {
  const { setName, msg, logicalSessionTimeoutMinutes } = await mongoose.connection.db.admin().command({ hello: 1 });
  return logicalSessionTimeoutMinutes != null && (setName || msg === 'isdbgrid')
    ? mongoose.connection.transaction(operation)
    : operation(null);
}
