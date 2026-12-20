import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import UserMaster from './pages/UserMaster.jsx';
import MenuAccess from './pages/MenuAccess.jsx';
import CompanyMaster from './pages/CompanyMaster.jsx';
import CustomerList from './pages/CustomerList.jsx';
import CustomerForm from './pages/CustomerForm.jsx';
import LoanForm from './pages/LoanForm.jsx';
import LoanList from './pages/LoanList.jsx';
import InterestCollection from './pages/InterestCollection.jsx';
import ReceivePayment from './pages/ReceivePayment.jsx';
import PaymentHistory from './pages/PaymentHistory.jsx';
import InterestRates from './pages/InterestRates.jsx';
import LoanNoSettings from './pages/LoanNoSettings.jsx';
import LoanRenewal from './pages/LoanRenewal.jsx';
import LoanClosure from './pages/LoanClosure.jsx';
import { OutstandingReport, OverdueReport, CollectionReport } from './pages/Reports.jsx';
import { Receipts, DayBook } from './pages/Billing.jsx';
import NotificationSettings from './pages/NotificationSettings.jsx';
import Notes from './pages/Notes.jsx';
import Layout from './components/Layout.jsx';
import PwaPrompt from './components/PwaPrompt.jsx';
import Icon from './components/Icon.jsx';
import { useT } from './i18n.jsx';

function Private() {
  const { user } = useAuth();
  return user ? <Layout><Outlet /></Layout> : <Navigate to="/login" replace />;
}

function Guard({ k, children }) {
  const { can } = useAuth();
  const t = useT();
  if (can(k)) return children;
  return (
    <div className="panel empty">
      <Icon name="shield" size={34} />
      <h2>{t('No access')}</h2>
      <p className="panel-note">{t('Ask an administrator to grant you this screen in Menu Access.')}</p>
    </div>
  );
}

export default function App() {
  const { user } = useAuth();
  return (
    <>
      <Routes>
        <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
        <Route element={<Private />}>
          <Route path="/" element={<Guard k="dashboard"><Dashboard /></Guard>} />
          <Route path="/customers" element={<Guard k="customers.list"><CustomerList /></Guard>} />
          <Route path="/customers/new" element={<Guard k="customers.register"><CustomerForm /></Guard>} />
          <Route path="/customers/:id/edit" element={<Guard k="customers.list"><CustomerForm /></Guard>} />
          <Route path="/loans/new" element={<Guard k="loans.new"><LoanForm /></Guard>} />
          <Route path="/loans/renewal" element={<Guard k="loans.renewal"><LoanRenewal /></Guard>} />
          <Route path="/loans/closure" element={<Guard k="loans.closure"><LoanClosure /></Guard>} />
          <Route path="/reports/outstanding" element={<Guard k="reports.outstanding"><OutstandingReport /></Guard>} />
          <Route path="/reports/overdue" element={<Guard k="reports.overdue"><OverdueReport /></Guard>} />
          <Route path="/reports/collection" element={<Guard k="reports.collection"><CollectionReport /></Guard>} />
          <Route path="/billing/receipts" element={<Guard k="billing.receipts"><Receipts /></Guard>} />
          <Route path="/billing/daybook" element={<Guard k="billing.daybook"><DayBook /></Guard>} />
          <Route path="/loans" element={<Guard k="loans.list"><LoanList /></Guard>} />
          <Route path="/loans/:id/edit" element={<Guard k="loans.list"><LoanForm key="edit" /></Guard>} />
          <Route path="/collections/interest" element={<Guard k="collections.interest"><InterestCollection /></Guard>} />
          <Route path="/collections/receive" element={<Guard k="collections.receive"><ReceivePayment /></Guard>} />
          <Route path="/collections/history" element={<Guard k="collections.history"><PaymentHistory /></Guard>} />
          <Route path="/config/users" element={<Guard k="config.users"><UserMaster /></Guard>} />
          <Route path="/config/menu-access" element={<Guard k="config.access"><MenuAccess /></Guard>} />
          <Route path="/config/interest" element={<Guard k="config.interest"><InterestRates /></Guard>} />
          <Route path="/config/loan-no" element={<Guard k="config.loanno"><LoanNoSettings /></Guard>} />
          <Route path="/config/notification" element={<Guard k="config.notify"><NotificationSettings /></Guard>} />
          <Route path="/config/notes" element={<Guard k="config.notes"><Notes /></Guard>} />
          <Route path="/config/company" element={<Guard k="config.company"><CompanyMaster /></Guard>} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <PwaPrompt />
    </>
  );
}
