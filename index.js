'use strict'

const config = require('./config')
const express = require('express');
const logger = require('morgan');
const app = express();
const cors = require('cors');
const helmet = require('helmet');
const TokenHelper = require('./helpers/token.helper');
const PassHelper = require('./helpers/pass.helper');
var fs = require('fs');
var https = require('https');

const mongojs = require('mongojs');
const { hash } = require('bcrypt');
const moment = require('moment');


const PORT = config.PORT;
const urlDB = config.DB;
const accesToken = config.TOKEN;




var db = mongojs(urlDB);
var id= mongojs.ObjectID;
var allowCrossTokenOrigin = (req, res, next) => {
    res.header("Access-Control-Allow-Origin", "*"); // Permiso a cualquier URL. Mejor acotar
    return next();
};
var allowCrossTokenMethods = (req, res, next) => {
    res.header("Access-Control-Allow-Methods", "*"); // Mejor acotar (GET,PUT,POST,DELETE)
    return next();
};
var allowCrossTokenHeaders = (req, res, next) => {
    res.header("Access-Control-Allow-Headers", "*"); // Mejor acotar
    return next();
};

// Declaramos los middlewareç

app.use(helmet());

var auth = (req, res, next)=> {
    if ( !req.headers.authorization ) {
        // si no se envía el token...
        res.status(401).json({ result: 'KO', msg: "Cabecera de autentificación tipo Bearer no encontrada [Authorization: Bearer jwtToken]"});
        return;
    }else{
        const token = req.headers.authorization.split(' ')[1];
        if(!token){
            res.status(401).json({result: 'KO', msg: "Token de acceso JWT no encontrada dentro de la cabecera[Authorization: Bearer jwtToken]"});
            return;
        }
        TokenHelper.decodificaToken(token)
            .then(UserID=>{
                req.user={
                    id: UserID,
                    token: token
                };
                return(next());
            })
            .catch(response=>{
                res.status(response.status);
                res.json({
                    result: 'KO',
                    message: response.message 
                });
            });
    };
    
};

app.use(cors());
app.use(allowCrossTokenOrigin);
app.use(allowCrossTokenMethods);
app.use(allowCrossTokenHeaders);



app.use(logger('dev'));
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
// probar con: tiny, short, dev, common, combined

// Implementamos el API RESTFul a través de los métodos

app.get('/', function(req, res){
    res.send('Hola, estas en la pagina inicial');
    console.log('Se recibio una petición get a través de https');
});


app.get('/api/user', auth,(req, res, next) => {
    db.user.find((err, coleccion)=>{
        if(err) return res.status(500).json({ result: 'KO', msg: err });
        res.json(coleccion);
    });
});

app.get('/api/user/:id', auth, (req, res, next) => {
    db.user.findOne({ _id: id(req.params.id) }, (err, elemento) => {
        if (err) return res.status(500).json({ result: 'KO', msg: err });
        res.json(elemento);
    });
});


app.post('/api/user', auth, (req, res, next) => {
    const elemento = req.body;
    
    db.user.save(elemento, (err, coleccionGuardada) => {
        if (err) return res.status(500).json({ result: 'KO', msg: err });
        res.json(coleccionGuardada);
    });
    
});


app.put('/api/user/:id', auth, (req, res, next) => {
    const elementoId = req.params.id;
    const elementoNuevo = req.body;
    db.user.update(
        { _id: id(elementoId) },
        { $set: elementoNuevo },
        { safe: true, multi: false },
        (err, elementoModif) => {
            if (err) return res.status(500).json({ result: 'KO', msg: err });
            res.json(elementoModif);
        }
    );
});

app.delete('/api/user/:id', auth, (req, res, next) => {
    const elementoId = req.params.id;
    db.user.remove({ _id: id(elementoId) }, (err, resultado) => {
        if (err) return res.status(500).json({ result: 'KO', msg: err });
        res.json(resultado);
    });
});


app.get('/api/auth', auth, (req, res, next) =>{
    db.user.find({},{"nombre": 1, "email": 1, "_id": 0},(err, coleccion)=>{
        if(err) return res.status(500).json({ result: 'KO', msg: err });
        res.json(coleccion);
    });
});


//POSIBLEMENTE ESTE MAL
app.get('/api/auth/me', auth, (req, res, next)=>{
    if(req.headers.authorization){
        const token = req.headers.authorization.split(' ')[1];
        TokenHelper.decodificaToken(token)
        .then(userId=>{
            db.user.findOne(({_id: id(userId)}), (err, userEncontrado)=>{
                if(err) return next(err);
                res.json(userEncontrado);
            })
        })
        .catch(response=>{
            res.status(response.status);
            res.json({
                result: 'KO',
                message: response.message
            });
        });
    }else{
        res.status(400).json({
            status: 400,
            result: 'KO',
            massage: 'Rellena el campo de autorizacion'
        });
        return;
    }
});


app.post('/api/auth',(req, res, next)=>{
    if(!req.body.email || !req.body.password){
        res.status(400).json({
            status: 400,
            result: 'KO',
            massage: 'Debe suministrar un correo y una contraseña'
        });
        return;
    }else{
        const email= req.body.email;
        const password = req.body.password;
        db.user.findOne(({email: email}), (err, userExiste)=>{

            if(err) return next (err);
            if(userExiste){
                PassHelper.comparaPassword(password, userExiste.password).then(iguales=>{
                    if(iguales){
                        db.user.update({email: email},
                            {$set:
                                {
                                    "email": userExiste.email,
                                    "displayName":userExiste.displayName,
                                    "password": userExiste.password,
                                    "signupDate":userExiste.signupDate,
                                    "lastLogin": moment().unix()
                                }
                            },(err)=>{
                            if(err) return next(err);
                            const token = TokenHelper.creaToken(userExiste);
                            const resultado={
                                result: "OK",
                                token: token,
                                usuario: userExiste
                            };
                            res.json(resultado);
                        });
                    }
                    else{
                        res.status(401).json({
                            status: 401,
                            result: 'KO',
                            message: 'El usuario no está registrado o la contraseña no es correcta'
                        });
                    }
                });
    
            }
            else{
                res.status(401).json({
                    status: 401,
                    result: 'KO',
                    message: 'El usuario no está registrado o la contraseña no es correcta'
                });
            }
        });

    }
    
});

app.post('/api/auth/reg', (req, res, next)=>{
    const email= req.body.email;
    const password = req.body.password;
    const name= req.body.name;
    if(!email|!password|!name){
        res.status(401).json({
            status: 401,
            result: 'KO',
            message: 'Rellena todos los parámetros para realizar el registro'
        });
        return;
    }
    db.user.findOne(({email: email}), (err, userExiste)=>{
        if(err) return next (err);
        if(userExiste){
            res.status(401).json({
                status: 401,
                result: 'KO',
                message: 'El Usuario introducido, ya existe'
            });
            return;
        }else{
            PassHelper.encriptaPassword(password).then(hash=>{
                const passEncript = hash;
                const newUser={
                    "email": email,
                    "displayName": name,
                    "password": passEncript,
                    "signupDate": moment().unix(),
                    "lastLogin": moment().unix()
                }
                db.user.save(newUser, (err, coleccionGuardada) => {
                    if (err) return res.status(500).json({ result: 'KO', msg: err });
                    const token = TokenHelper.creaToken(coleccionGuardada);
                        const resultado={
                            result: "OK",
                            token: token,
                            usuario: coleccionGuardada
                        };
                    res.json(resultado);
                });
            });
            
        }
        
    });


});

// Lanzamos nuestro servicio API
https.createServer({
    cert: fs.readFileSync('./cert/cert.pem'),
    key: fs.readFileSync('./cert/key.pem')
},app).listen(PORT, function(){
    console.log(`API RESTful AUTH ejecutándose en https://localhost:${PORT}/api/{user|auth}/{id}`);
});
