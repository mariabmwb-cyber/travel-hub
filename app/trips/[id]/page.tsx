import { Suspense } from 'react';
import TravelWorkspace from '../../components/TravelWorkspace';
async function Trip({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <TravelWorkspace initialTripId={id} />; }
export default function Page({ params }: { params: Promise<{ id: string }> }) { return <Suspense fallback={<main className="planner-shell"><p className="planner-content">Loading your trip...</p></main>}><Trip params={params} /></Suspense>; }
