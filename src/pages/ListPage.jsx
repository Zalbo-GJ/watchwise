import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useShelf } from "../shelf/ShelfContext";
import { useAuth } from "../auth/AuthContext";
import { useGuard } from "../shelf/useGuard";
import { firebaseConfigured } from "../firebase";
import { getList } from "../social/socialStore";
import { listPath, profilePath } from "../social/share";
import PosterGrid from "../components/PosterGrid";
import CopyLink from "../components/CopyLink";

const sameItem = (a, b) => a.mediaType === b.mediaType && a.tmdbId === b.tmdbId;

function OwnerTools({ list }) {
  const { updateList, deleteList, guest } = useShelf();
  const { guard, askSignIn } = useGuard();
  const [name, setName] = useState(list.name);
  const [description, setDescription] = useState(list.description);
  const [confirming, setConfirming] = useState(false);
  const navigate = useNavigate();

  useEffect(() => setName(list.name), [list.name]);
  useEffect(() => setDescription(list.description), [list.description]);

  const saveName = () => {
    const n = name.trim();
    if (!n) setName(list.name);
    else if (n !== list.name) guard(() => updateList(list.id, { name: n }));
  };
  const saveDescription = () => {
    if (description !== list.description) guard(() => updateList(list.id, { description: description.slice(0, 500) }));
  };
  const remove = async () => {
    await guard(() => deleteList(list.id));
    navigate("/lists");
  };

  return (
    <div className="list-owner">
      <label htmlFor="list-title" className="sr-only">List name</label>
      <input
        id="list-title"
        className="list-title-input"
        value={name}
        maxLength={80}
        onChange={(e) => setName(e.target.value)}
        onBlur={saveName}
        onKeyDown={(e) => e.key === "Enter" && e.target.blur()}
      />
      <label htmlFor="list-desc" className="sr-only">Description</label>
      <textarea
        id="list-desc"
        className="list-desc-input"
        placeholder="Add a description (optional)"
        rows={2}
        maxLength={500}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        onBlur={saveDescription}
      />
      <div className="list-share">
        {guest ? (
          <p className="stat-note">
            This list is saved on this device. <button type="button" className="link-btn" onClick={askSignIn}>Sign in</button> to share it.
          </p>
        ) : (
          firebaseConfigured && (
            <>
              <label className="switch">
                <input
                  type="checkbox"
                  role="switch"
                  checked={list.public}
                  onChange={() => guard(() => updateList(list.id, { public: !list.public }))}
                />
                <span className="switch-track" aria-hidden="true" />
                <span>Public — anyone with the link can view it</span>
              </label>
              {list.public && <CopyLink path={listPath(list.id)} />}
            </>
          )
        )}
      </div>
      <div className="list-danger">
        {confirming ? (
          <>
            <span>Delete “{list.name}”? This can't be undone.</span>
            <button type="button" className="btn btn-danger" onClick={remove}>Delete list</button>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)}>Keep it</button>
          </>
        ) : (
          <button type="button" className="btn btn-ghost" onClick={() => setConfirming(true)}>Delete list…</button>
        )}
      </div>
    </div>
  );
}

function ListPage() {
  const { id } = useParams();
  const { lists, ready, updateList } = useShelf();
  const { user } = useAuth();
  const { guard } = useGuard();
  const live = lists.find((l) => l.id === id);
  const [remote, setRemote] = useState({ loading: true, list: null });

  useEffect(() => {
    let cancelled = false;
    if (live || !firebaseConfigured || id.startsWith("local-")) {
      setRemote({ loading: false, list: null });
      return undefined;
    }
    setRemote({ loading: true, list: null });
    getList(id).then((list) => !cancelled && setRemote({ loading: false, list }));
    return () => {
      cancelled = true;
    };
  }, [id, live]);

  // Your own list may arrive by direct read before the live listener catches up.
  const list = live || remote.list;
  const mine = !!list && (!!live || (!!user && list.ownerUid === user.uid));
  if (!list && (remote.loading || !ready)) return <div className="shelf-page"><p className="shelf-status">Loading list...</p></div>;
  if (!list) {
    return (
      <div className="shelf-page">
        <h1 className="shelf-title">List not found</h1>
        <p className="import-lede">This list is private, was deleted, or the link is wrong.</p>
        <Link to="/lists" className="see-all">Your lists</Link>
      </div>
    );
  }

  const removeItem = (item) =>
    guard(() => updateList(list.id, { items: list.items.filter((i) => !sameItem(i, item)) }));

  return (
    <div className="shelf-page list-page">
      <p className="eyebrow">
        {mine ? <Link to="/lists">My lists</Link> : <>A list by <Link to={profilePath(list.ownerUid)}>{list.ownerName || "a Watchwise user"}</Link></>}
      </p>
      {mine ? (
        <OwnerTools list={list} />
      ) : (
        <>
          <h1 className="shelf-title">{list.name}</h1>
          {list.description && <p className="import-lede">{list.description}</p>}
        </>
      )}
      <p className="stat-note list-count">{list.items.length} title{list.items.length === 1 ? "" : "s"}</p>
      {list.items.length ? (
        <PosterGrid items={list.items} onRemove={mine ? removeItem : undefined} />
      ) : (
        <div className="shelf-empty"><p>Nothing here yet. Use “Add to list” on any title page.</p></div>
      )}
    </div>
  );
}

export default ListPage;
