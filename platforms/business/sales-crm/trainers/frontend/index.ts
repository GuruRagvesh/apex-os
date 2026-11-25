// Sales CRM Trainers — frontend surface.
//
// The two screens are the only views intended for outside consumption; the dialogs below them are internal and are
// deliberately not re-exported. The Requirements slice reads trainers through the API (options, detail) and the
// types exported from the shared entry, not through these screens.

export { default as TrainerList } from './screens/TrainerList';
export { default as TrainerDetail } from './screens/TrainerDetail';

export { availabilityLabel, ratingText, trainerName } from './lib/trainer-view';
