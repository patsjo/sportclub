/** The paid maps of this browser, so they can be downloaded again. Only the user removes them. */

export interface IStoredMapOrder {
  url: string;
  orderId: number;
  orderCode: string;
  token: string;
  title: string;
  pages: number;
  creDate: string;
}

const storageKey = 'mapExportOrders';

export const storedMapOrders = (url: string): IStoredMapOrder[] => {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    return Array.isArray(value) ? value.filter((order: IStoredMapOrder) => order?.url === url && order.token) : [];
  } catch {
    return [];
  }
};

const save = (orders: IStoredMapOrder[]) => {
  try {
    localStorage.setItem(storageKey, JSON.stringify(orders));
  } catch {
    // Private mode or full, the list is only a help
  }
};

const all = (): IStoredMapOrder[] => {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
};

export const storeMapOrder = (order: IStoredMapOrder) =>
  save([order, ...all().filter(o => !(o.url === order.url && o.orderId === order.orderId))]);

export const removeStoredMapOrder = (url: string, orderId: number) =>
  save(all().filter(o => !(o.url === url && o.orderId === orderId)));
