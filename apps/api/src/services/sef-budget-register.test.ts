import { beforeEach, describe, expect, it, vi } from 'vitest';

import { findJbkjs, resetSefBudgetRegister } from './sef-budget-register';

const connection = { environment: 'DEMO' as const, apiKey: 'key-1' };

const company = (
  jbkjs: string | null,
  taxId: string,
  registrationNumber: string,
  name: string,
) => ({
  BugetCompanyNumber: jbkjs,
  RegistrationCode: registrationNumber,
  VatRegistrationCode: taxId,
  Name: name,
});

const register = JSON.stringify([
  company('01244', '101456803', '08050481', 'OŠ Svetozar Miletić'),
  company(null, '101987198', '17321480', 'OMV Srbija'),
  // A town and one of its bodies share a PIB; the matični broj tells them apart.
  company('91762', '102152909', '07049234', 'Predsednik opštine'),
  company('91763', '102152909', '07049235', 'Skupština opštine'),
]);

const ok = () => new Response(register, { status: 200 });

beforeEach(() => {
  resetSefBudgetRegister();
});

describe('findJbkjs', () => {
  it('finds a JBKJS by PIB and downloads the register once', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(ok()));
    const school = { taxId: '101456803', registrationNumber: '08050481' };

    expect(await findJbkjs(connection, school, 1000, fetchMock)).toEqual({
      kind: 'FOUND',
      jbkjs: '01244',
      name: 'OŠ Svetozar Miletić',
    });
    expect(
      await findJbkjs(
        connection,
        { taxId: '101987198', registrationNumber: null },
        1000,
        fetchMock,
      ),
    ).toEqual({ kind: 'NOT_FOUND' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('tells institutions sharing a PIB apart by matični broj', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(ok()));

    expect(
      await findJbkjs(
        connection,
        { taxId: '102152909', registrationNumber: '07049235' },
        1000,
        fetchMock,
      ),
    ).toMatchObject({ kind: 'FOUND', jbkjs: '91763' });

    const ambiguous = await findJbkjs(
      connection,
      { taxId: '102152909', registrationNumber: null },
      1000,
      fetchMock,
    );
    expect(ambiguous.kind).toBe('AMBIGUOUS');
    expect(
      ambiguous.kind === 'AMBIGUOUS' && ambiguous.options.map((option) => option.jbkjs),
    ).toEqual(['91762', '91763']);
  });

  it('answers LOADING instead of waiting past the limit, and has the answer later', async () => {
    let finish: (response: Response) => void = () => undefined;
    const fetchMock = vi.fn().mockReturnValue(
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
    );
    const school = { taxId: '101456803', registrationNumber: '08050481' };

    expect(await findJbkjs(connection, school, 10, fetchMock)).toEqual({ kind: 'LOADING' });

    finish(ok());
    expect(await findJbkjs(connection, school, 1000, fetchMock)).toMatchObject({ kind: 'FOUND' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not ask SEF again right after a failed download', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 500 }));
    const school = { taxId: '101456803', registrationNumber: null };

    expect(await findJbkjs(connection, school, 1000, fetchMock)).toEqual({ kind: 'UNAVAILABLE' });
    expect(await findJbkjs(connection, school, 1000, fetchMock)).toEqual({ kind: 'UNAVAILABLE' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
