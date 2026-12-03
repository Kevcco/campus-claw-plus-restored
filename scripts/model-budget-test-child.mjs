// Test process only; no production profile, keys, network or model client.
import {ProjectBudget,testProfile} from './model-budget-project.mjs'
try{
 const [directory,id,action,...extra]=process.argv.slice(2)
 if(extra.length || !['initialize','status'].includes(action))throw Error('Invalid test action')
 console.log(JSON.stringify(new ProjectBudget(testProfile(directory,id))[action]()))
}catch{process.exitCode=1}
