const express = require("express");
const cors = require("cors");
const path = require("path");
const fs = require("fs");
const child_process = require("child_process");


const {

    userExists,
    listUsers,
    createUser,
    login,
    getUser,
    updateUserSettings,
    updateUserPassword,
    createSessionCookie,
    clearSessionCookie,
    getCurrentUserName,
    setUserBlock,
    setUserRole,
    resetUserPassword,
    getAiUsage,
    getRelayPublishSettings,
    saveRelayPublishSettings

} = require("./services/user_service");



const {

    saveSettings,
    getSettings,
    setConnectionStatus

} = require("./services/ai_settings_service");



const {

    createDiagnosticPlan,
    continueDiagnostic,
    diagnosticDialog,
    consoleAssistant,
    modelResearch,
    supportMaterials,
    toolAvailability,
    testConnection

} = require("./services/ai_service");



const {

    createReport

} = require("./services/report_service");

const {
    getWeather
} = require("./services/weather_service");

const {
    fetchRelayStatus
} = require("./services/relay_service");

const {
    publishRelayJson
} = require("./services/relay_publish_service");





const app = express();


const PORT = 8787;



app.use(cors());


app.use(
(req,res,next)=>{


    if(/\.(html|css|js)$/i.test(req.path)){
        res.setHeader(
            "Cache-Control",
            "no-store, no-cache, must-revalidate, proxy-revalidate"
        );
    }


    next();


});


app.use(
    express.json({
        limit:"10mb"
    })
);



// важно: отключаем автоматический index.html
app.use(
    express.static(
        path.join(__dirname,"public"),
        {
            index:false
        }
    )
);


app.use(
    "/reports",
    express.static(
        path.join(__dirname,"reports")
    )
);




// ================================
// CASE STORAGE
// ================================


const CASES_DIR =
path.join(
    __dirname,
    "data",
    "cases"
);



if(!fs.existsSync(CASES_DIR)){


    fs.mkdirSync(
        CASES_DIR,
        {
            recursive:true
        }
    );


}




function generateId(){


    return Date.now()
    .toString(36);

}





function saveCase(data){


    if(!data.id){

        data.id =
        generateId();

    }



    data.updatedAt =
    new Date()
    .toISOString();



    fs.writeFileSync(

        path.join(
            CASES_DIR,
            data.id+".json"
        ),

        JSON.stringify(
            data,
            null,
            2
        ),

        "utf8"

    );


    return data;

}





function readCase(id){


    const file =

    path.join(
        CASES_DIR,
        id+".json"
    );


    if(!fs.existsSync(file)){

        return null;

    }


    return JSON.parse(
        fs.readFileSync(
            file,
            "utf8"
        )
    );


}

function requireUser(req, res){
    const user = getUser(req);

    if(!user.name){
        res.status(401).json({ error:"user not selected" });
        return null;
    }

    return user;
}

function requireAdmin(req, res){
    const user = requireUser(req, res);

    if(!user){
        return null;
    }

    if(user.role !== "admin"){
        res.status(403).json({ error:"admin only" });
        return null;
    }

    return user;
}


function deleteCase(id){


    const file =
    path.join(
        CASES_DIR,
        id+".json"
    );


    if(!fs.existsSync(file)){

        return false;

    }


    fs.unlinkSync(file);


    return true;

}



app.post(
"/api/ai/model-research",
async(req,res)=>{
    if(!requireUser(req, res)){
        return;
    }


    try{


        res.json(
            await modelResearch(
                req.body,
                req
            )
        );


    }
    catch(e){


        res.status(500)
        .json({
            error:e.message
        });


    }


});





// ================================
// USER
// ================================


app.get(
"/api/user/status",
(req,res)=>{


    res.json({

        exists:userExists(),
        users:listUsers()

    });


});




app.get(
"/api/user/list",
(req,res)=>{


    res.json({
        users:listUsers()
    });


});





app.post(
"/api/user/create",
(req,res)=>{
    const current = getUser(req);
    const users = listUsers();

    if(users.length && current.role !== "admin"){
        return res.status(403).json({
            success:false,
            error:"admin only"
        });
    }

    const result = createUser(
        req.body.name,
        req.body.password
    );

    res.json(result);
});





app.post(
"/api/user/login",
(req,res)=>{


    const result = login(
        req.body.name,
        req.body.password
    );

    if(result.success && result.user?.name){
        res.setHeader("Set-Cookie", createSessionCookie(result.user.name));

        if(result.user.role === "admin"){
            const relaySettings = getRelayPublishSettings(result.user.name, true);

            if(relaySettings.enabled && relaySettings.autoPublishOnLogin && relaySettings.endpoint && relaySettings.token){
                publishRelayJson(relaySettings)
                .then(published=>{
                    console.log("[relay] auto-published on admin login", published?.contentSha || "");
                })
                .catch(error=>{
                    console.warn("[relay] auto-publish failed on admin login", error.message);
                });
            }
        }
    }

    res.json(result);


});





app.post(
"/api/user/logout",
(req,res)=>{


    res.setHeader(
        "Set-Cookie",
        clearSessionCookie()
    );

    res.json({
        success:true
    });


});




app.get(
"/api/user/profile",
(req,res)=>{
    const user = requireUser(req, res);
    if(!user){
        return;
    }
    res.json(user);


});

app.get(
"/api/admin/users",
(req,res)=>{
    if(!requireAdmin(req, res)){
        return;
    }

    res.json({
        users:listUsers()
    });
});

app.post(
"/api/admin/users/:name/block",
(req,res)=>{
    if(!requireAdmin(req, res)){
        return;
    }

    const blocked = Boolean(req.body.blocked);
    const success = setUserBlock(req.params.name, blocked);

    res.json({
        success
    });
});

app.post(
"/api/admin/users/:name/role",
(req,res)=>{
    if(!requireAdmin(req, res)){
        return;
    }

    const success = setUserRole(req.params.name, req.body.role);

    res.json({
        success
    });
});

app.post(
"/api/admin/users/:name/reset-password",
(req,res)=>{
    if(!requireAdmin(req, res)){
        return;
    }

    const nextPassword = String(req.body.password || "").trim();

    if(!nextPassword){
        return res.status(400).json({
            success:false,
            error:"password required"
        });
    }

    const success = resetUserPassword(req.params.name, nextPassword);

    res.json({
        success
    });
});









// ================================
// CASES
// ================================


app.post(
"/api/cases",
(req,res)=>{
    if(!requireUser(req, res)){
        return;
    }


    res.json(

        saveCase({
            ...req.body,

            diagnosticPlan:[],

            status:"diagnosis",

            createdAt:
            new Date()
            .toISOString()

        })

    );


});





app.get(
"/api/cases",
(req,res)=>{
    if(!requireUser(req, res)){
        return;
    }


    const files =
    fs.readdirSync(
        CASES_DIR
    );



    const cases =

    files

    .filter(
        f=>f.endsWith(".json")
    )

    .map(

        f=>

        JSON.parse(

            fs.readFileSync(

                path.join(
                    CASES_DIR,
                    f
                ),

                "utf8"

            )

        )

    );



    res.json(cases);


});






app.get(
"/api/cases/:id",
(req,res)=>{
    if(!requireUser(req, res)){
        return;
    }


    const item =
    readCase(
        req.params.id
    );


    if(!item){

        return res.status(404)
        .json({error:"not found"});

    }


    res.json(item);


});


app.delete(
"/api/cases/:id",
(req,res)=>{
    if(!requireAdmin(req, res)){
        return;
    }


    if(!deleteCase(req.params.id)){

        return res.status(404)
        .json({error:"not found"});

    }


    res.json({
        success:true
    });


});


app.post(
"/api/user/settings",
(req,res)=>{
    if(!requireUser(req, res)){
        return;
    }


    res.json(
        updateUserSettings(
            req.body,
            req
        )
    );


});


app.post(
"/api/user/password",
(req,res)=>{
    if(!requireUser(req, res)){
        return;
    }


    res.json(
        updateUserPassword(
            req.body,
            req
        )
    );


});


app.get(
"/api/relay/status",
async(req,res)=>{


    res.json(
        await fetchRelayStatus()
    );


});



app.get(
"/api/weather",
async(req,res)=>{


    try{
        const user = getUser(req);
        res.json(
            await getWeather(user.city || "Москва")
        );
    }
    catch(error){
        res.status(500)
        .json({
            error:error.message
        });
    }


});





app.put(
"/api/cases/:id",
(req,res)=>{
    if(!requireUser(req, res)){
        return;
    }


    const old =
    readCase(
        req.params.id
    );



    if(!old){

        return res.status(404)
        .json({error:"not found"});

    }



    res.json(

        saveCase({

            ...old,

            ...req.body,

            id:
            old.id

        })

    );


});









// ================================
// AI SETTINGS
// ================================


app.get(
"/api/ai/settings",
(req,res)=>{
    if(!requireUser(req, res)){
        return;
    }


    res.json(
        getSettings(req)
    );


});






app.post(
"/api/ai/settings",
(req,res)=>{
    if(!requireUser(req, res)){
        return;
    }


    res.json(
        saveSettings(
            req.body,
            req
        )
    );


});

app.get(
"/api/relay/config",
(req,res)=>{
    if(!requireAdmin(req, res)){
        return;
    }

    res.json(getRelayPublishSettings(req));
});

app.post(
"/api/relay/config",
(req,res)=>{
    if(!requireAdmin(req, res)){
        return;
    }

    res.json(saveRelayPublishSettings(req.body, req));
});

app.post(
"/api/relay/publish",
async(req,res)=>{
    if(!requireAdmin(req, res)){
        return;
    }

    try{
        res.json(await publishRelayJson(getRelayPublishSettings(req, true)));
    }
    catch(error){
        res.status(500).json({ error:error.message });
    }
});






app.get(
"/api/ai/usage",
(req,res)=>{
    if(!requireUser(req, res)){
        return;
    }


    res.json(
        getAiUsage(req)
    );


});




app.post(
"/api/ai/test",
async(req,res)=>{
    if(!requireUser(req, res)){
        return;
    }


    const result =
    await testConnection(req);



    if(result.success){

        setConnectionStatus(true, req);

    }



    res.json(result);


});









// ================================
// AI DIAGNOSTICS
// ================================


app.post(
"/api/ai/diagnostic-plan",
async(req,res)=>{
    if(!requireUser(req, res)){
        return;
    }


    try{


        const result = await createDiagnosticPlan(req.body, req);
        res.json(result);


    }

    catch(e){


        res.status(500)
        .json({

            error:e.message

        });


    }


});







app.post(
"/api/ai/next-diagnostic-step",
async(req,res)=>{
    if(!requireUser(req, res)){
        return;
    }


    try{


        res.json(

            await continueDiagnostic(
                req.body,
                req
            )

        );


    }

    catch(e){


        res.status(500)
        .json({

            error:e.message

        });


    }


});






app.post(
"/api/ai/diagnostic-dialog",
async(req,res)=>{
    if(!requireUser(req, res)){
        return;
    }


    try{


        res.json(

            await diagnosticDialog(
                req.body,
                req
            )

        );


    }

    catch(e){


        res.status(500)
        .json({

            error:e.message

        });


    }


});






app.post(
"/api/ai/console-assistant",
async(req,res)=>{
    if(!requireUser(req, res)){
        return;
    }


    try{


        res.json(

            await consoleAssistant(
                req.body,
                req
            )

        );


    }

    catch(e){


        res.status(500)
        .json({

            error:e.message

        });


    }


});









app.post(
"/api/ai/support-materials",
async(req,res)=>{
    if(!requireUser(req, res)){
        return;
    }


    try{


        res.json(
            await supportMaterials(
                req.body,
                req
            )
        );


    }
    catch(e){


        res.status(500)
        .json({
            error:e.message
        });


    }


});


app.post(
"/api/ai/tool-availability",
async(req,res)=>{
    if(!requireUser(req, res)){
        return;
    }

    try{
        res.json(
            await toolAvailability(
                req.body,
                req
            )
        );
    }
    catch(e){
        res.status(500)
        .json({
            error:e.message
        });
    }
});



// ================================
// REPORT
// ================================


app.post(
"/api/cases/:id/report",
(req,res)=>{
    if(!requireUser(req, res)){
        return;
    }


    const item =
    readCase(
        req.params.id
    );


    if(!item){

        return res.status(404)
        .json({
            error:"not found"
        });

    }



    const file =
    createReport(item);


    res.json({

        success:true,

        file,

        url:
        "/reports/" + path.basename(file)

    });


});









// ================================
// START PAGE
// ================================


app.get(
"/",
(req,res)=>{


    if(getUser(req).name){
        return res.sendFile(
            path.join(
                __dirname,
                "public",
                "index.html"
            )
        );
    }


    if(!userExists()){


        return res.sendFile(

            path.join(

                __dirname,

                "public",

                "welcome.html"

            )

        );

    }




    res.sendFile(

        path.join(

            __dirname,

            "public",

            "login.html"

        )

    );


});









app.listen(
PORT,
()=>{


    console.log(
        "================================="
    );


    console.log(
        "Belkin AI Diagnostics"
    );


    console.log(
        "http://localhost:"+PORT
    );


    console.log(
        "================================="
    );



    if(process.env.BELKIN_APP_WINDOW !== "1"){
        child_process.exec(
            `start http://localhost:${PORT}`
        );
    }


});
