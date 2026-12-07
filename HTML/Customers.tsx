import { useEffect, useState } from 'react';
import type { Customer, Transaction } from '../types';
import Modal from '../components/Modal';
import { mountNavigation } from './navigationClient';

interface Props {
  customers: Customer[];
  transactions: Transaction[];
}

export default function Customers({ customers, transactions }: Props) {
  useEffect(() => {
    mountNavigation('customer-management').catch(error => console.error(error));
  }, []);

  const [selected, setSelected] = useState<Customer | null>(null);
  const orders = selected
    ? transactions.filter(t => t.customerName === selected.name).sort((a, b) => b.date.localeCompare(a.date))
    : [];

  return (
    <main id="main" className="p-6 space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-gray-900">Customer Management</h1>
        <p className="text-sm text-gray-400">Customer directory and purchase overview</p>
      </div>

      <div className="bg-white rounded-2xl shadow-[0_2px_8px_rgba(0,0,0,0.05)] overflow-x-auto">
        <table className="w-full text-sm min-w-[900px]">
          <thead className="bg-gray-50/50 border-b border-gray-100">
            <tr className="text-xs text-gray-400">
              <th className="px-4 py-3 align-top text-left font-medium">Customer ID</th>
              <th className="px-4 py-3 align-top text-left font-medium">Name</th>
              <th className="px-4 py-3 align-top text-left font-medium">Address</th>
              <th className="px-4 py-3 align-top text-left font-medium">Email</th>
              <th className="px-4 py-3 align-top text-left font-medium">Contact Number</th>
              <th className="px-4 py-3 align-top text-right font-medium">Total Orders</th>
              <th className="px-4 py-3 align-top text-right font-medium">Total Spent</th>
              <th className="px-4 py-3 align-top text-right font-medium">Last Order</th>
              <th className="px-4 py-3 align-top text-center font-medium">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {customers.map(c => (
              <tr key={c.id} className="hover:bg-gray-50/50 transition-colors">
                <td className="px-4 py-3 align-top font-mono text-xs text-gray-500">{c.id}</td>
                <td className="px-4 py-3 align-top font-semibold text-gray-700 whitespace-nowrap">{c.name}</td>
                <td className="px-4 py-3 align-top min-w-[260px]">
                  <div className="text-sm text-gray-700">{c.address.street}</div>
                  <div className="text-xs text-gray-500">Brgy. {c.address.barangay}, {c.address.city}</div>
                  <div className="text-xs text-gray-400">{c.address.province}, {c.address.region} · {c.address.postalCode}</div>
                </td>
                <td className="px-4 py-3 align-top text-gray-600 whitespace-nowrap"><a href={`mailto:${c.email}`} className="hover:text-blush-700 transition-colors">{c.email}</a></td>
                <td className="px-4 py-3 align-top text-gray-600 whitespace-nowrap tabular-nums">{c.contactNumber}</td>
                <td className="px-4 py-3 align-top text-right text-gray-600">{c.totalOrders}</td>
                <td className="px-4 py-3 align-top text-right font-semibold text-blush-700">₱{c.totalSpent.toLocaleString()}</td>
                <td className="px-4 py-3 align-top text-right text-xs text-gray-400">{c.lastOrder}</td>
                <td className="px-4 py-3 align-top text-center">
                  <button onClick={() => setSelected(c)} className="text-xs font-medium text-blush-700 hover:bg-blush-100 active:bg-blush-200 px-3 py-1.5 rounded-lg transition-colors">
                    View
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected && (
        <Modal size="lg" title={`${selected.name} · Order Details`} onClose={() => setSelected(null)}>
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-xl bg-blush-50 px-4 py-3">
              <div>
                <p className="text-xs text-gray-400">Customer ID</p>
                <p className="text-sm font-semibold text-gray-700">{selected.id}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-gray-400">Recorded transactions</p>
                <p className="text-sm font-semibold text-blush-700">{orders.length}</p>
              </div>
            </div>
            <div className="overflow-x-auto rounded-xl border border-gray-100">
              <table className="w-full min-w-[620px] text-sm">
                <thead className="bg-gray-50/70 text-xs text-gray-400">
                  <tr>
                    <th className="px-3 py-2.5 text-left font-medium">Date</th>
                    <th className="px-3 py-2.5 text-left font-medium">Product</th>
                    <th className="px-3 py-2.5 text-left font-medium">Variation</th>
                    <th className="px-3 py-2.5 text-right font-medium">Quantity</th>
                    <th className="px-3 py-2.5 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {orders.flatMap(order => order.items.map((item, index) => (
                    <tr key={`${order.id}-${index}`}>
                      <td className="px-3 py-3 text-xs text-gray-500">{order.date}</td>
                      <td className="px-3 py-3 font-medium text-gray-700">{item.product}</td>
                      <td className="px-3 py-3 text-gray-500">{item.variation}</td>
                      <td className="px-3 py-3 text-right text-gray-600">{item.quantity}</td>
                      <td className="px-3 py-3 text-right font-semibold text-blush-700">₱{item.amount.toLocaleString()}</td>
                    </tr>
                  )))}
                  {orders.length === 0 && (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-400">No transaction details found</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </Modal>
      )}
    </main>
  );
}
