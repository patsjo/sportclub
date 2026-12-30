import { useCallback } from 'react';
import { PostJsonData } from '../../utils/api';
import { useMobxStore } from '../../utils/mobxStore';

/** Calls the event map module, with the login of the session when something is saved */
export const useEventMapApi = () => {
  const { clubModel, sessionModel } = useMobxStore();
  const eventMapModule = clubModel.module('EventMap');
  const queryUrl = eventMapModule?.queryUrl;
  const updateUrl = eventMapModule?.updateUrl;
  // Primitive dependency, sessionModel.authorizationHeader is a new object every time it is read
  const { token } = sessionModel;

  const query = useCallback(
    <T>(data: Record<string, unknown>) =>
      queryUrl ? PostJsonData<T>(queryUrl, data, true) : Promise.reject(new Error('Missing EventMap queryUrl')),
    [queryUrl]
  );

  const save = useCallback(
    <T>(data: Record<string, unknown>) =>
      updateUrl
        ? PostJsonData<T>(updateUrl, data, true, token ? { Authorization: 'Bearer ' + token } : {}, 1)
        : Promise.reject(new Error('Missing EventMap updateUrl')),
    [updateUrl, token]
  );

  return { query, save, enabled: !!queryUrl, canSave: !!updateUrl };
};
