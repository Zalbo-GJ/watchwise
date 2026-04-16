import { HashRouter as Router, Route, Routes } from "react-router-dom";
import Movies from "./components/movie";
import Nav from "./components/nav";
import TvSeries from "./components/tv";
import Home from "./components/home";
import Footer from "./components/footer";
import Search from "./components/search";
import TitleDetail from "./pages/TitleDetail";
import PickForMeConnected from "./pages/PickForMeConnected";
import Shelf from "./pages/Shelf";
import Settings from "./pages/Settings";
import Stats from "./pages/Stats";
import Import from "./pages/Import";
import Profile from "./pages/Profile";
import Lists from "./pages/Lists";
import ListPage from "./pages/ListPage";
import Together from "./pages/Together";
import CommandPalette from "./components/CommandPalette";
import ExtensionBridge from "./extension/ExtensionBridge";
import { SearchProvider } from "./searchContext";
import { AuthProvider } from "./auth/AuthContext";
import { ShelfProvider } from "./shelf/ShelfContext";

function App() {
  // const { search, setSearch } = useContext(SearchContext);

  return (
    <Router>
      <AuthProvider>
        <ShelfProvider>
          <div className="App">
            <SearchProvider>
              <Nav />
              <Routes>
                <Route exact path="/" element={<Home />} />
                <Route path="/tv" element={<TvSeries />} />
                <Route path="/movie" element={<Movies />} />

                <Route path="/recommend" element={<PickForMeConnected />} />
                <Route path="/shelf" element={<Shelf />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/stats" element={<Stats />} />
                <Route path="/import" element={<Import />} />
                <Route path="/u/:uid" element={<Profile />} />
                <Route path="/lists" element={<Lists />} />
                <Route path="/list/:id" element={<ListPage />} />
                <Route path="/together" element={<Together />} />
                <Route path="/title/:mediaType/:id" element={<TitleDetail />} />
                <Route path="/srch" element={<Search done={false} />} />
              </Routes>
              <Footer />
              <CommandPalette />
              <ExtensionBridge />
            </SearchProvider>
          </div>
        </ShelfProvider>
      </AuthProvider>
    </Router>
  );
}

export default App;
