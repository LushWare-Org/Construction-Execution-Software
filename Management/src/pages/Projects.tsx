import { useEffect, useState, type FormEvent } from "react";
import { api, type Project, type ProjectStatus } from "../lib/api";

const statuses: ProjectStatus[] = ["planning", "active", "on_hold", "completed", "cancelled"];

export function Projects() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      setProjects(await api.listProjects());
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    try {
      const project = await api.createProject({ name });
      setProjects((current) => [project, ...current]);
      setName("");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleStatus(id: string, status: ProjectStatus) {
    try {
      const updated = await api.updateProject(id, { status });
      setProjects((current) => current.map((p) => (p.id === id ? updated : p)));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <section>
      <h2>Projects</h2>

      <form className="row" onSubmit={handleCreate}>
        <input placeholder="New project name" value={name} onChange={(e) => setName(e.target.value)} required />
        <button type="submit">Add project</button>
      </form>

      {error && <p className="error">{error}</p>}

      {loading ? (
        <p className="muted">Loading…</p>
      ) : projects.length === 0 ? (
        <p className="muted">No projects yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Status</th>
              <th>Created</th>
            </tr>
          </thead>
          <tbody>
            {projects.map((project) => (
              <tr key={project.id}>
                <td>{project.name}</td>
                <td>
                  <select
                    value={project.status}
                    onChange={(e) => handleStatus(project.id, e.target.value as ProjectStatus)}
                  >
                    {statuses.map((s) => (
                      <option key={s} value={s}>
                        {s.replace("_", " ")}
                      </option>
                    ))}
                  </select>
                </td>
                <td>{new Date(project.created_at).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
