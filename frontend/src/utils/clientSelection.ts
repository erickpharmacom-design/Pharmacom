interface ClientRecordIdentifier {
  id: string | number | null | undefined;
}

export const findClientRecordById = <T extends ClientRecordIdentifier>(
  records: T[],
  clientId: number
): T | undefined => records.find((record) => Number(record.id) === clientId);
