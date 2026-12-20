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
    { key: 'loans.renewal', label: 'Loan Renewal', to: '/loans/renewal' },
    { key: 'loans.closure', label: 'Loan Closure', to: '/loans/closure' },
  ] },
  { label: 'Collections', icon: 'wallet', items: [
    { key: 'collections.receive', label: 'Receive Payment', to: '/collections/receive' },
    { key: 'collections.interest', label: 'Interest Collection', to: '/collections/interest' },
    { key: 'collections.history', label: 'Payment History', to: '/collections/history' },
  ] },
  { label: 'Billing', icon: 'receipt', items: [
    { key: 'billing.receipts', label: 'Receipts', to: '/billing/receipts' },
    { key: 'billing.daybook', label: 'Day Book', to: '/billing/daybook' },
  ] },
  { label: 'Reports', icon: 'file', items: [
    { key: 'reports.outstanding', label: 'Outstanding Report', to: '/reports/outstanding' },
    { key: 'reports.overdue', label: 'Overdue Report', to: '/reports/overdue' },
    { key: 'reports.collection', label: 'Collection Month Wise', to: '/reports/collection' },
  ] },
  { label: 'Configuration', icon: 'settings', items: [
    { key: 'config.users', label: 'User Master', to: '/config/users' },
    { key: 'config.access', label: 'Menu Access', to: '/config/menu-access' },
    { key: 'config.company', label: 'Company Master', to: '/config/company' },
    { key: 'config.interest', label: 'Interest Rates', to: '/config/interest' },
    { key: 'config.loanno', label: 'Loan No Settings', to: '/config/loan-no' },
    { key: 'config.notify', label: 'Notification', to: '/config/notification' },
    { key: 'config.notes', label: 'Notes', to: '/config/notes' },
  ] },
];

// Flat list of grantable screens, grouped, for the Menu Access page
export const SCREENS = MENU.flatMap((m) => (m.items
  ? m.items.map((i) => ({ ...i, group: m.label }))
  : [{ key: m.key, label: m.label, group: m.label }]));
