// Sidebar + Menu Access screens. Keys must match backend/src/menus.js.
export const MENU = [
  { label: 'Dashboard', icon: 'grid', key: 'dashboard', to: '/' },
  { label: 'Customers', icon: 'userPlus', items: [
    { key: 'customers.register', label: 'Customer Registration', to: '/customers/new' },
    { key: 'customers.list', label: 'Customer List', to: '/customers' },
  ] },
  { label: 'Loans', icon: 'gem', items: [
    { key: 'loans.new', label: 'New Jewel Loan', to: '/loans/new' },
    { key: 'loans.list', label: 'Loan List', to: '/loans' },
    { key: 'loans.renewal', label: 'Loan Renewal' },
    { key: 'loans.closure', label: 'Loan Closure' },
  ] },
  { label: 'Collections', icon: 'wallet', items: [
    { key: 'collections.receive', label: 'Receive Payment' },
    { key: 'collections.interest', label: 'Interest Collection', to: '/collections/interest' },
    { key: 'collections.history', label: 'Payment History' },
  ] },
  { label: 'Billing', icon: 'receipt', items: [
    { key: 'billing.receipts', label: 'Receipts' },
    { key: 'billing.daybook', label: 'Day Book' },
  ] },
  { label: 'Reports', icon: 'file', items: [
    { key: 'reports.outstanding', label: 'Outstanding Report' },
    { key: 'reports.overdue', label: 'Overdue Report' },
    { key: 'reports.collection', label: 'Collection Month Wise' },
  ] },
  { label: 'Configuration', icon: 'settings', items: [
    { key: 'config.users', label: 'User Master', to: '/config/users' },
    { key: 'config.access', label: 'Menu Access', to: '/config/menu-access' },
    { key: 'config.company', label: 'Company Master', to: '/config/company' },
    { key: 'config.interest', label: 'Interest Rates', to: '/config/interest' },
  ] },
];

// Flat list of grantable screens, grouped, for the Menu Access page
export const SCREENS = MENU.flatMap((m) => (m.items
  ? m.items.map((i) => ({ ...i, group: m.label }))
  : [{ key: m.key, label: m.label, group: m.label }]));
