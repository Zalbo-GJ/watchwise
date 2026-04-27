import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { FiPlus } from "react-icons/fi";
import { useShelf } from "../shelf/ShelfContext";
import { useGuard } from "../shelf/useGuard";
import ListCard from "../components/ListCard";

function Lists() {
  const { lists, createList, guest } = useShelf();
  const { guard } = useGuard();
  const [name, setName] = useState("");
  const navigate = useNavigate();

  const create = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    const n = name;
    setName("");
    await guard(async () => {
      const id = await createList(n);
      if (id) navigate(`/list/${id}`);
    });
  };

  return (
    <div className="shelf-page lists-page">
      <h1 className="shelf-title">My lists</h1>
      <p className="import-lede">
        Collections beyond Want, Watching and Watched — “Halloween”, “With mum”, “Best of 2026”.
        {guest ? " Sign in to share a list with a link." : " Make one public to share it with a link."}
      </p>
      <form className="list-new" onSubmit={create}>
        <label htmlFor="list-name" className="sr-only">List name</label>
        <input id="list-name" placeholder="Name a new list" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn btn-primary" disabled={!name.trim()}>
          <FiPlus aria-hidden="true" /> Create list
        </button>
      </form>
      {lists.length ? (
        <div className="list-cards">{lists.map((l) => <ListCard key={l.id} list={l} showPrivacy />)}</div>
      ) : (
        <div className="shelf-empty"><p>No lists yet. Create one here, or use “Add to list” on any title.</p></div>
      )}
    </div>
  );
}

export default Lists;
