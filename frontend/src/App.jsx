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
import InterestRates from './pages/InterestRates.jsx';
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
          <Route path="/loans" element={<Guard k="loans.list"><LoanList /></Guard>} />
          <Route path="/loans/:id/edit" element={<Guard k="loans.list"><LoanForm key="edit" /></Guard>} />
          <Route path="/collections/interest" element={<Guard k="collections.interest"><InterestCollection /></Guard>} />
          <Route path="/config/users" element={<Guard k="config.users"><UserMaster /></Guard>} />
          <Route path="/config/menu-access" element={<Guard k="config.access"><MenuAccess /></Guard>} />
          <Route path="/config/interest" element={<Guard k="config.interest"><InterestRates /></Guard>} />
          <Route path="/config/company" element={<Guard k="config.company"><CompanyMaster /></Guard>} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <PwaPrompt />
    </>
  );
}
