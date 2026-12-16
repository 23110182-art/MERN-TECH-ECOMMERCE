export function getLineRefund(order, item, quantity, alreadyReturned = item.returnedQuantity || 0) {
  const units = Number(item.quantity);
  const gross = Number(item.unitPrice) * units;
  const items = order.items || [];
  const lineGross = (line) => Number(line.unitPrice) * Number(line.quantity);
  const grossOrder = items.reduce((sum, line) => sum + lineGross(line), 0);
  const index = items.findIndex((line) => String(line._id) === String(item._id));
  const precedingGross = items.slice(0, Math.max(0, index)).reduce((sum, line) => sum + lineGross(line), 0);
  const manualDiscount = Math.max(0, Number(order.discountAmount || 0) - Number(order.promotion?.amount || 0));
  const allocatedManual = grossOrder
    ? Math.round(manualDiscount * (precedingGross + gross) / grossOrder) -
      Math.round(manualDiscount * precedingGross / grossOrder)
    : 0;
  const lineDiscount = Number(item.promotionDiscountAmount || 0) + allocatedManual;
  const net = Math.max(0, gross - lineDiscount);
  return Math.round(net * (Number(alreadyReturned) + Number(quantity)) / units) -
    Math.round(net * Number(alreadyReturned) / units);
}
